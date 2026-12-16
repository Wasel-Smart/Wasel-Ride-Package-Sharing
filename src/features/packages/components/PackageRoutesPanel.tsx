import { useEffect, useMemo, useState } from 'react';
import { MapPin, Package, Truck, Calendar, Weight } from 'lucide-react';
import { useLanguage } from '../../../contexts/LanguageContext';
import { useLocalAuth } from '../../../contexts/LocalAuth';
import { DS, r } from '../../../pages/waselServiceShared';
import { SH } from '../../../utils/wasel-ds';
import { CITIES } from '../../../pages/waselCoreRideData';

interface PackageRoute {
  route_id: string;
  driver_id: string;
  origin_city: string;
  destination_city: string;
  departure_time: string;
  available_weight_kg: number;
  max_weight_kg: number;
  available_slots: number;
  accepted_sizes: string[];
  conditions: string | null;
  price_per_kg_jod: number | null;
  status: string;
  trip_id: string | null;
  created_at: string;
}

interface PackageRoutesPanelProps {
  onSelectRoute?: (route: PackageRoute) => void;
}

async function fetchRoutes(from: string, to: string, token: string): Promise<PackageRoute[]> {
  const params = new URLSearchParams();
  if (from) { params.set('from', from); }
  if (to) { params.set('to', to); }
  params.set('limit', '20');
  const url = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/make-server-0b1f4071/package-routes?${params.toString()}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) { throw new Error(await res.text()); }
  return res.json() as Promise<PackageRoute[]>;
}

async function publishRoute(payload: Record<string, unknown>, token: string): Promise<PackageRoute> {
  const url = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/make-server-0b1f4071/package-routes`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText })) as { error?: string };
    throw new Error(err.error ?? res.statusText);
  }
  const data = await res.json() as { route: PackageRoute };
  return data.route;
}

export function PackageRoutesPanel({ onSelectRoute }: PackageRoutesPanelProps) {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const { session } = useLocalAuth() as { user: { id: string } | null; session: { access_token: string } | null };

  const [mode, setMode] = useState<'search' | 'publish'>('search');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [routes, setRoutes] = useState<PackageRoute[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // publish form
  const [pubFrom, setPubFrom] = useState('');
  const [pubTo, setPubTo] = useState('');
  const [pubWeight, setPubWeight] = useState('50');
  const [pubSlots, setPubSlots] = useState('5');
  const [pubDeparture, setPubDeparture] = useState('');
  const [pubPrice, setPubPrice] = useState('');
  const [pubConditions, setPubConditions] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [publishDone, setPublishDone] = useState<string | null>(null);

  const token = session?.access_token ?? '';

  const handleSearch = async () => {
    if (!from && !to) { return; }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchRoutes(from, to, token);
      setRoutes(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : ar ? 'تعذّر تحميل المسارات' : 'Could not load routes');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (from || to) { void handleSearch(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePublish = async () => {
    if (!pubFrom || !pubTo || !pubDeparture) {
      setError(ar ? 'المسار ووقت الانطلاق مطلوبان' : 'Route and departure time are required');
      return;
    }
    setPublishing(true);
    setError(null);
    try {
      const route = await publishRoute({
        origin_city:      pubFrom,
        destination_city: pubTo,
        departure_time:   new Date(pubDeparture).toISOString(),
        max_weight_kg:    parseFloat(pubWeight) || 50,
        max_slots:        parseInt(pubSlots, 10) || 5,
        price_per_kg_jod: parseFloat(pubPrice) || undefined,
        conditions:       pubConditions || undefined,
        accepted_sizes:   ['small', 'medium', 'large'],
      }, token);
      setPublishDone(route.route_id);
      setMode('search');
      setFrom(pubFrom);
      setTo(pubTo);
      void handleSearch();
    } catch (e) {
      setError(e instanceof Error ? e.message : ar ? 'تعذّر نشر المسار' : 'Could not publish route');
    } finally {
      setPublishing(false);
    }
  };

  const cityList = useMemo(() => (CITIES as string[]).slice(0, 20), []);

  const fmtDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(ar ? 'ar-JO' : 'en-JO', { dateStyle: 'medium', timeStyle: 'short' });
    } catch { return iso; }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Mode toggle */}
      <div style={{ display: 'flex', gap: 8, background: 'var(--muted)', borderRadius: r(12), padding: 4 }}>
        {(['search', 'publish'] as const).map(m => (
          <button
            key={m}
            onClick={() => setMode(m)}
            style={{
              flex: 1, height: 38, borderRadius: r(10), border: 'none', cursor: 'pointer',
              fontWeight: mode === m ? 800 : 600, fontSize: '0.83rem',
              background: mode === m ? DS.gradG : 'transparent',
              color: mode === m ? 'var(--foreground)' : 'var(--muted-foreground)',
            }}
          >
            {m === 'search'
              ? (ar ? 'ابحث عن سائق' : 'Find a Driver')
              : (ar ? 'انشر مسارك' : 'Publish Route')}
          </button>
        ))}
      </div>

      {error && (
        <div style={{ background: '#ff444420', border: '1px solid #ff4444', borderRadius: r(8), padding: '8px 12px', color: '#ff6666', fontSize: '0.82rem' }}>
          {error}
        </div>
      )}

      {publishDone && (
        <div style={{ background: '#00e5ff15', border: `1px solid ${DS.cyan}`, borderRadius: r(8), padding: '8px 12px', color: DS.cyan, fontSize: '0.82rem' }}>
          {ar ? `تم نشر مسارك بنجاح.` : `Route published successfully.`}
        </div>
      )}

      {mode === 'search' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8 }}>
            <select
              value={from} onChange={e => setFrom(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: r(8), border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontSize: '0.85rem' }}
            >
              <option value="">{ar ? 'من' : 'From'}</option>
              {cityList.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              value={to} onChange={e => setTo(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: r(8), border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontSize: '0.85rem' }}
            >
              <option value="">{ar ? 'إلى' : 'To'}</option>
              {cityList.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <button
              onClick={() => void handleSearch()}
              disabled={loading}
              style={{ padding: '8px 16px', borderRadius: r(8), border: 'none', background: DS.gradG, color: 'var(--foreground)', fontWeight: 700, cursor: loading ? 'wait' : 'pointer' }}
            >
              {loading ? '…' : (ar ? 'بحث' : 'Search')}
            </button>
          </div>

          {routes.length === 0 && !loading && (
            <div style={{ textAlign: 'center', color: 'var(--muted-foreground)', padding: '24px 0', fontSize: '0.85rem' }}>
              {ar ? 'لا توجد مسارات متاحة حالياً لهذا الممر.' : 'No open routes for this corridor right now.'}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {routes.map(route => (
              <div
                key={route.route_id}
                style={{
                  background: 'var(--card)', border: '1px solid var(--border)',
                  borderRadius: r(12), padding: '14px 16px', boxShadow: SH.sm,
                  cursor: onSelectRoute ? 'pointer' : 'default',
                }}
                onClick={() => onSelectRoute?.(route)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.95rem' }}>
                    <MapPin size={14} color={DS.gold} />
                    {route.origin_city}
                    <span style={{ color: 'var(--muted-foreground)' }}>→</span>
                    {route.destination_city}
                  </div>
                  <span style={{ fontSize: '0.78rem', background: '#00e5ff18', color: DS.cyan, borderRadius: r(6), padding: '2px 8px', fontWeight: 700 }}>
                    {route.available_slots} {ar ? 'خانات' : 'slots'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--muted-foreground)' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Calendar size={12} /> {fmtDate(route.departure_time)}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Weight size={12} /> {route.available_weight_kg} kg
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Package size={12} /> {route.accepted_sizes.join(', ')}
                  </span>
                  {route.price_per_kg_jod !== null && (
                    <span style={{ color: DS.gold, fontWeight: 700 }}>
                      {route.price_per_kg_jod.toFixed(2)} JOD/kg
                    </span>
                  )}
                </div>
                {route.conditions && (
                  <div style={{ marginTop: 6, fontSize: '0.78rem', color: 'var(--muted-foreground)', borderTop: '1px solid var(--border)', paddingTop: 6 }}>
                    {route.conditions}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {mode === 'publish' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--muted-foreground)', display: 'block', marginBottom: 4 }}>
                {ar ? 'من' : 'From'}
              </label>
              <select value={pubFrom} onChange={e => setPubFrom(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: r(8), border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontSize: '0.85rem' }}>
                <option value="">{ar ? 'اختر المدينة' : 'Select city'}</option>
                {cityList.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--muted-foreground)', display: 'block', marginBottom: 4 }}>
                {ar ? 'إلى' : 'To'}
              </label>
              <select value={pubTo} onChange={e => setPubTo(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: r(8), border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontSize: '0.85rem' }}>
                <option value="">{ar ? 'اختر المدينة' : 'Select city'}</option>
                {cityList.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label style={{ fontSize: '0.78rem', color: 'var(--muted-foreground)', display: 'block', marginBottom: 4 }}>
              {ar ? 'وقت الانطلاق' : 'Departure time'}
            </label>
            <input type="datetime-local" value={pubDeparture} onChange={e => setPubDeparture(e.target.value)}
              style={{ width: '100%', padding: '8px 10px', borderRadius: r(8), border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontSize: '0.85rem', boxSizing: 'border-box' }} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--muted-foreground)', display: 'block', marginBottom: 4 }}>
                {ar ? 'الوزن المتاح (كغ)' : 'Available weight (kg)'}
              </label>
              <input type="number" min="1" max="2000" value={pubWeight} onChange={e => setPubWeight(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: r(8), border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontSize: '0.85rem', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--muted-foreground)', display: 'block', marginBottom: 4 }}>
                {ar ? 'عدد الطرود' : 'Package slots'}
              </label>
              <input type="number" min="1" max="50" value={pubSlots} onChange={e => setPubSlots(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: r(8), border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontSize: '0.85rem', boxSizing: 'border-box' }} />
            </div>
          </div>

          <div>
            <label style={{ fontSize: '0.78rem', color: 'var(--muted-foreground)', display: 'block', marginBottom: 4 }}>
              {ar ? 'السعر لكل كغ (JOD) — اختياري' : 'Price per kg (JOD) — optional'}
            </label>
            <input type="number" min="0" step="0.5" value={pubPrice} onChange={e => setPubPrice(e.target.value)} placeholder="0.00"
              style={{ width: '100%', padding: '8px 10px', borderRadius: r(8), border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontSize: '0.85rem', boxSizing: 'border-box' }} />
          </div>

          <div>
            <label style={{ fontSize: '0.78rem', color: 'var(--muted-foreground)', display: 'block', marginBottom: 4 }}>
              {ar ? 'شروط القبول — اختياري' : 'Acceptance conditions — optional'}
            </label>
            <textarea value={pubConditions} onChange={e => setPubConditions(e.target.value)} rows={2}
              placeholder={ar ? 'مثال: لا ملابس، لا إلكترونيات ثمينة' : 'e.g. No clothing, no high-value electronics'}
              style={{ width: '100%', padding: '8px 10px', borderRadius: r(8), border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontSize: '0.85rem', resize: 'vertical', boxSizing: 'border-box' }} />
          </div>

          <button
            onClick={() => void handlePublish()}
            disabled={publishing || !pubFrom || !pubTo || !pubDeparture}
            style={{
              height: 44, borderRadius: r(10), border: 'none',
              background: publishing ? 'var(--muted)' : DS.gradG,
              color: 'var(--foreground)', fontWeight: 800, fontSize: '0.9rem',
              cursor: publishing ? 'wait' : 'pointer',
            }}
          >
            <Truck size={16} style={{ marginInlineEnd: 6, verticalAlign: 'middle' }} />
            {publishing ? (ar ? 'جارٍ النشر…' : 'Publishing…') : (ar ? 'انشر المسار' : 'Publish Route')}
          </button>
        </div>
      )}
    </div>
  );
}
