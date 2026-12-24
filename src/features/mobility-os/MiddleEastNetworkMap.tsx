import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe2, Layers3, RotateCcw } from 'lucide-react';
import type * as LeafletNamespace from 'leaflet';
import type { LayerGroup, Map as LeafletMap, TileLayer } from 'leaflet';
import { TILE_CONFIGS } from '../../components/MapConfig';
import type { CorridorProjection } from './model';
import 'leaflet/dist/leaflet.css';
import './MiddleEastNetworkMap.css';


type RuntimeSource = 'server' | 'fallback';
type MapStyle = 'dark' | 'terrain';
type LayerFilter = 'all' | 'passengers' | 'cargo' | 'pressure';

interface MiddleEastNetworkMapProps {
  corridors: CorridorProjection[];
  selectedCorridorId: string;
  onSelectCorridor: (corridorId: string) => void;
  source: RuntimeSource;
  language: string;
}

interface MarketHub {
  id: string;
  city: string;
  cityAr: string;
  country: string;
  countryAr: string;
  lat: number;
  lng: number;
  tier: 'core' | 'regional';
  aliases: string[];
  labelDirection?: 'top' | 'right' | 'bottom' | 'left';
}

const MARKET_HUBS: MarketHub[] = [
  { id: 'amman', city: 'Amman', cityAr: 'عمّان', country: 'Jordan', countryAr: 'الأردن', lat: 31.9539, lng: 35.9106, tier: 'core', aliases: ['amman', 'عمّان', 'عمان'], labelDirection: 'left' },
  { id: 'irbid', city: 'Irbid', cityAr: 'إربد', country: 'Jordan', countryAr: 'الأردن', lat: 32.5568, lng: 35.8469, tier: 'core', aliases: ['irbid', 'اربد', 'إربد'], labelDirection: 'top' },
  { id: 'aqaba', city: 'Aqaba', cityAr: 'العقبة', country: 'Jordan', countryAr: 'الأردن', lat: 29.5321, lng: 35.0063, tier: 'core', aliases: ['aqaba', 'العقبة'], labelDirection: 'left' },
  { id: 'zarqa', city: 'Zarqa', cityAr: 'الزرقاء', country: 'Jordan', countryAr: 'الأردن', lat: 32.0728, lng: 36.088, tier: 'core', aliases: ['zarqa', 'الزرقاء'] },
  { id: 'madaba', city: 'Madaba', cityAr: 'مادبا', country: 'Jordan', countryAr: 'الأردن', lat: 31.7197, lng: 35.7939, tier: 'core', aliases: ['madaba', 'مادبا'] },
  { id: 'jerash', city: 'Jerash', cityAr: 'جرش', country: 'Jordan', countryAr: 'الأردن', lat: 32.2747, lng: 35.8961, tier: 'core', aliases: ['jerash', 'جرش'] },
  { id: 'ajloun', city: 'Ajloun', cityAr: 'عجلون', country: 'Jordan', countryAr: 'الأردن', lat: 32.3326, lng: 35.7519, tier: 'core', aliases: ['ajloun', 'عجلون'] },
  { id: 'mafraq', city: 'Mafraq', cityAr: 'المفرق', country: 'Jordan', countryAr: 'الأردن', lat: 32.3429, lng: 36.208, tier: 'core', aliases: ['mafraq', 'المفرق'] },
  { id: 'karak', city: 'Karak', cityAr: 'الكرك', country: 'Jordan', countryAr: 'الأردن', lat: 31.1853, lng: 35.7048, tier: 'core', aliases: ['karak', 'الكرك', 'al karak'] },
  { id: 'tafila', city: 'Tafila', cityAr: 'الطفيلة', country: 'Jordan', countryAr: 'الأردن', lat: 30.8375, lng: 35.6042, tier: 'core', aliases: ['tafila', 'الطفيلة'] },
  { id: 'maan', city: "Ma'an", cityAr: 'معان', country: 'Jordan', countryAr: 'الأردن', lat: 30.1962, lng: 35.736, tier: 'core', aliases: ["maan", "ma'an", 'معان'] },
  { id: 'riyadh', city: 'Riyadh', cityAr: 'الرياض', country: 'Saudi Arabia', countryAr: 'السعودية', lat: 24.7136, lng: 46.6753, tier: 'regional', aliases: ['riyadh', 'الرياض', 'saudi arabia', 'ksa'], labelDirection: 'bottom' },
  { id: 'jeddah', city: 'Jeddah', cityAr: 'جدة', country: 'Saudi Arabia', countryAr: 'السعودية', lat: 21.4858, lng: 39.1925, tier: 'regional', aliases: ['jeddah', 'جدة'] },
  { id: 'dubai', city: 'Dubai', cityAr: 'دبي', country: 'UAE', countryAr: 'الإمارات', lat: 25.2048, lng: 55.2708, tier: 'regional', aliases: ['dubai', 'دبي', 'uae', 'united arab emirates'], labelDirection: 'right' },
  { id: 'abu-dhabi', city: 'Abu Dhabi', cityAr: 'أبوظبي', country: 'UAE', countryAr: 'الإمارات', lat: 24.4539, lng: 54.3773, tier: 'regional', aliases: ['abu dhabi', 'abudhabi', 'أبوظبي'] },
  { id: 'baghdad', city: 'Baghdad', cityAr: 'بغداد', country: 'Iraq', countryAr: 'العراق', lat: 33.3152, lng: 44.3661, tier: 'regional', aliases: ['baghdad', 'بغداد', 'iraq'], labelDirection: 'right' },
  { id: 'beirut', city: 'Beirut', cityAr: 'بيروت', country: 'Lebanon', countryAr: 'لبنان', lat: 33.8938, lng: 35.5018, tier: 'regional', aliases: ['beirut', 'بيروت', 'lebanon'], labelDirection: 'left' },
  { id: 'damascus', city: 'Damascus', cityAr: 'دمشق', country: 'Syria', countryAr: 'سوريا', lat: 33.5138, lng: 36.2765, tier: 'regional', aliases: ['damascus', 'دمشق', 'syria'], labelDirection: 'right' },
  { id: 'ramallah', city: 'Ramallah', cityAr: 'رام الله', country: 'Palestine', countryAr: 'فلسطين', lat: 31.9038, lng: 35.2034, tier: 'regional', aliases: ['ramallah', 'رام الله', 'palestine'], labelDirection: 'left' },
  { id: 'cairo', city: 'Cairo', cityAr: 'القاهرة', country: 'Egypt', countryAr: 'مصر', lat: 30.0444, lng: 31.2357, tier: 'regional', aliases: ['cairo', 'القاهرة', 'egypt'], labelDirection: 'left' },
  { id: 'alexandria', city: 'Alexandria', cityAr: 'الإسكندرية', country: 'Egypt', countryAr: 'مصر', lat: 31.2001, lng: 29.9187, tier: 'regional', aliases: ['alexandria', 'الإسكندرية'] },
  { id: 'kuwait', city: 'Kuwait City', cityAr: 'مدينة الكويت', country: 'Kuwait', countryAr: 'الكويت', lat: 29.3759, lng: 47.9774, tier: 'regional', aliases: ['kuwait', 'kuwait city', 'مدينة الكويت'], labelDirection: 'top' },
  { id: 'doha', city: 'Doha', cityAr: 'الدوحة', country: 'Qatar', countryAr: 'قطر', lat: 25.2854, lng: 51.531, tier: 'regional', aliases: ['doha', 'الدوحة', 'qatar'], labelDirection: 'top' },
  { id: 'manama', city: 'Manama', cityAr: 'المنامة', country: 'Bahrain', countryAr: 'البحرين', lat: 26.2285, lng: 50.586, tier: 'regional', aliases: ['manama', 'المنامة', 'bahrain'], labelDirection: 'right' },
  { id: 'muscat', city: 'Muscat', cityAr: 'مسقط', country: 'Oman', countryAr: 'عُمان', lat: 23.588, lng: 58.3829, tier: 'regional', aliases: ['muscat', 'مسقط', 'oman'], labelDirection: 'right' },
  { id: 'ankara', city: 'Ankara', cityAr: 'أنقرة', country: 'Türkiye', countryAr: 'تركيا', lat: 39.9334, lng: 32.8597, tier: 'regional', aliases: ['ankara', 'أنقرة', 'turkey', 'türkiye'], labelDirection: 'top' },
  { id: 'tehran', city: 'Tehran', cityAr: 'طهران', country: 'Iran', countryAr: 'إيران', lat: 35.6892, lng: 51.389, tier: 'regional', aliases: ['tehran', 'طهران', 'iran'], labelDirection: 'right' },
  { id: 'nicosia', city: 'Nicosia', cityAr: 'نيقوسيا', country: 'Cyprus', countryAr: 'قبرص', lat: 35.1856, lng: 33.3823, tier: 'regional', aliases: ['nicosia', 'نيقوسيا', 'cyprus'], labelDirection: 'left' },
];

const REGION_BOUNDS: [[number, number], [number, number]] = [[12.5, 24.0], [42.2, 63.5]];
const TILE_URLS: Record<MapStyle, { url: string; attribution: string; maxZoom: number; subdomains?: string }> = {
  dark: {
    url: TILE_CONFIGS.roadmap.url,
    attribution: TILE_CONFIGS.roadmap.attribution,
    maxZoom: TILE_CONFIGS.roadmap.maxZoom,
    subdomains: 'abcd',
  },
  terrain: {
    url: TILE_CONFIGS.terrain.url,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · SRTM © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    maxZoom: TILE_CONFIGS.terrain.maxZoom,
    subdomains: 'abc',
  },
};

const LAYER_COPY: Record<LayerFilter, { en: string; ar: string }> = {
  all: { en: 'All corridors', ar: 'كل الممرات' },
  passengers: { en: 'Passenger capacity', ar: 'سعة الركاب' },
  cargo: { en: 'Parcel capacity', ar: 'سعة الطرود' },
  pressure: { en: 'High demand', ar: 'الطلب المرتفع' },
};

function normalizeName(value: string): string {
  return value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
}

function normalizeArabic(value: string): string {
  return value.normalize('NFKC').replace(/\p{M}/gu, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').trim();
}

function resolveHub(value: string): MarketHub | undefined {
  const normalized = normalizeName(value);
  const arabicNormalized = normalizeArabic(value);
  return MARKET_HUBS.find(hub =>
    hub.aliases.some(alias => {
      const candidate = normalizeName(alias);
      if (normalized && candidate && (normalized === candidate || (candidate.length > 3 && normalized.includes(candidate)))) {return true;}
      const arabicCandidate = normalizeArabic(alias);
      return Boolean(arabicNormalized && arabicCandidate && arabicNormalized === arabicCandidate);
    }),
  );
}

function routePoints(from: MarketHub, to: MarketHub): [number, number][] {
  const distance = Math.hypot(to.lat - from.lat, to.lng - from.lng);
  const bow = Math.min(2.1, Math.max(0.25, distance * 0.055));
  const points: [number, number][] = [];
  for (let index = 0; index <= 24; index += 1) {
    const t = index / 24;
    const latitude = from.lat + (to.lat - from.lat) * t + Math.sin(Math.PI * t) * bow;
    const longitude = from.lng + (to.lng - from.lng) * t;
    points.push([latitude, longitude]);
  }
  return points;
}

function makeHubIcon(L: typeof LeafletNamespace, hub: MarketHub, connected: boolean) {
  const stateClass = connected ? 'is-connected' : hub.tier === 'core' ? 'is-core' : 'is-market';
  const html =
    '<span class="wasel-region-hub ' + stateClass + '">' +
      '<span class="wasel-region-hub__stem"></span>' +
      '<span class="wasel-region-hub__halo"></span>' +
      '<span class="wasel-region-hub__head"><span></span></span>' +
      '<span class="wasel-region-hub__base"></span>' +
    '</span>';
  return L.divIcon({
    className: 'wasel-region-hub-icon',
    html,
    iconSize: [38, 56],
    iconAnchor: [19, 51],
    tooltipAnchor: [0, -48],
  });
}

function corridorVisible(item: CorridorProjection, filter: LayerFilter): boolean {
  if (filter === 'passengers') {
    return item.corridor.seats_total > 0 || item.seats_available > 0;
  }
  if (filter === 'cargo') {
    return item.corridor.cargo_total_kg > 0 || item.cargo_available_kg > 0;
  }
  if (filter === 'pressure') {
    return item.demand_pressure >= 1.08 || item.utilization >= 0.72;
  }
  return true;
}

function getCorridorColor(item: CorridorProjection, selected: boolean): string {
  if (selected) {return '#FFBE5C';}
  if (item.demand_pressure >= 1.08 || item.utilization >= 0.72) {return '#FF9A74';}
  if (item.cargo_available_kg > 0) {return '#47D69E';}
  return '#58DDFF';
}

function tooltipNode(text: string): HTMLElement {
  const node = document.createElement('span');
  node.textContent = text;
  return node;
}

export function MiddleEastNetworkMap({
  corridors,
  selectedCorridorId,
  onSelectCorridor,
  source,
  language,
}: MiddleEastNetworkMapProps) {
  const isArabic = language === 'ar';
  const mapElementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<typeof LeafletNamespace | null>(null);
  const tileLayerRef = useRef<TileLayer | null>(null);
  const overlayRef = useRef<LayerGroup | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyle>('dark');
  const [filter, setFilter] = useState<LayerFilter>('all');
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(false);

  const mappedCorridors = useMemo(() => (source === 'server' ? corridors : [])
    .map(item => ({
      item,
      from: resolveHub(item.corridor.origin),
      to: resolveHub(item.corridor.destination),
    }))
    .filter((entry): entry is { item: CorridorProjection; from: MarketHub; to: MarketHub } =>
      Boolean(entry.from && entry.to && entry.from.id !== entry.to.id && corridorVisible(entry.item, filter)),
    ), [corridors, filter, source]);

  const selectedCorridor = source === 'server'
    ? corridors.find(item => item.corridor.id === selectedCorridorId) ?? null
    : null;
  const statusLabel = source === 'server'
    ? (isArabic ? 'بيانات متصلة بالخدمة' : 'Connected service data')
    : (isArabic ? 'بيانات احتياطية · ليست مباشرة' : 'Fallback data · not live');

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;

    const initialize = async () => {
      if (!mapElementRef.current || mapRef.current) {return;}
      try {
        const module = await import('leaflet');
        if (cancelled || !mapElementRef.current) {return;}
        const L = module.default ?? module;
        leafletRef.current = L;
        const map = L.map(mapElementRef.current, {
          center: [27.5, 43.8],
          zoom: 4,
          minZoom: 3,
          maxZoom: 11,
          zoomControl: false,
          attributionControl: true,
          scrollWheelZoom: true,
          preferCanvas: false,
          worldCopyJump: false,
        });
        L.control.zoom({ position: 'topright' }).addTo(map);
        const tileConfig = TILE_URLS.dark;
        const tiles = L.tileLayer(tileConfig.url, {
          attribution: tileConfig.attribution,
          maxZoom: tileConfig.maxZoom,
          subdomains: tileConfig.subdomains ?? 'abc',
          crossOrigin: true,
        }).addTo(map);
        const overlay = L.layerGroup().addTo(map);
        mapRef.current = map;
        tileLayerRef.current = tiles;
        overlayRef.current = overlay;
        map.fitBounds(REGION_BOUNDS, { padding: [24, 24], maxZoom: 4 });
        requestAnimationFrame(() => map.invalidateSize({ pan: false }));
        if (typeof ResizeObserver !== 'undefined' && mapElementRef.current) {
          resizeObserver = new ResizeObserver(() => map.invalidateSize({ pan: false }));
          resizeObserver.observe(mapElementRef.current);
        }
        setMapReady(true);
      } catch {
        if (!cancelled) {
          setMapReady(false);
          setMapError(true);
        }
      }
    };

    void initialize();
    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      overlayRef.current = null;
      leafletRef.current = null;
    };
  }, []);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const overlay = overlayRef.current;
    if (!L || !map || !overlay) {return;}

    overlay.clearLayers();
    const activeHubIds = new Set<string>();

    mappedCorridors.forEach(({ item, from, to }) => {
      activeHubIds.add(from.id);
      activeHubIds.add(to.id);
      const selected = item.corridor.id === selectedCorridorId;
      const color = getCorridorColor(item, selected);
      const points = routePoints(from, to);
      const detail = isArabic
        ? from.cityAr + ' ↔ ' + to.cityAr
        : from.city + ' ↔ ' + to.city;
      const lineWidth = selected ? 7 : Math.max(3, Math.min(6, 2.5 + item.utilization * 3.2));
      const halo = L.polyline(points, {
        color,
        weight: lineWidth + 8,
        opacity: selected ? 0.2 : 0.11,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(overlay);
      const line = L.polyline(points, {
        color,
        weight: lineWidth,
        opacity: selected ? 1 : 0.86,
        lineCap: 'round',
        lineJoin: 'round',
        className: 'wasel-region-live-line',
        dashArray: item.cargo_available_kg > 0 ? '7 7' : undefined,
      }).addTo(overlay);
      const tooltip = tooltipNode(
        detail + ' · ' +
        String(item.seats_available) + (isArabic ? ' مقعد متاح' : ' seats available') + ' · ' +
        String(item.cargo_available_kg) + ' kg',
      );
      line.bindTooltip(tooltip, { sticky: true, className: 'wasel-region-route-tooltip' });
      line.on('click', () => onSelectCorridor(item.corridor.id));
      void halo;
    });

    MARKET_HUBS.forEach(hub => {
      const connected = source === 'server' && activeHubIds.has(hub.id);
      const marker = L.marker([hub.lat, hub.lng], {
        icon: makeHubIcon(L, hub, connected),
        title: isArabic ? hub.cityAr + ' · ' + hub.countryAr : hub.city + ' · ' + hub.country,
        keyboard: true,
        riseOnHover: true,
        zIndexOffset: connected ? 900 : hub.tier === 'core' ? 500 : 0,
      }).addTo(overlay);

      const label = isArabic ? hub.cityAr : hub.city;
      marker.bindPopup(tooltipNode(label + ' · ' + (isArabic ? hub.countryAr : hub.country)), { className: 'wasel-region-hub-popup' });
      if (['amman', 'irbid', 'aqaba', 'riyadh', 'cairo', 'baghdad', 'beirut', 'dubai', 'ankara'].includes(hub.id)) {
        marker.bindTooltip(tooltipNode(label), {
          permanent: true,
          direction: hub.labelDirection ?? 'top',
          offset: [0, -12],
          className: 'wasel-region-city-label',
          opacity: 1,
        });
      } else {
        marker.bindTooltip(tooltipNode(label), {
          direction: 'top',
          offset: [0, -12],
          className: 'wasel-region-city-label',
          opacity: 1,
        });
      }
    });
  }, [mappedCorridors, selectedCorridorId, isArabic, onSelectCorridor, source, mapReady]);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) {return;}
    tileLayerRef.current?.remove();
    const config = TILE_URLS[mapStyle];
    tileLayerRef.current = L.tileLayer(config.url, {
      attribution: config.attribution,
      maxZoom: config.maxZoom,
      subdomains: config.subdomains ?? 'abc',
      crossOrigin: true,
    }).addTo(map);
  }, [mapStyle, mapReady]);

  const resetRegion = () => {
    mapRef.current?.fitBounds(REGION_BOUNDS, { padding: [24, 24], maxZoom: 4, animate: true });
  };

  const filters: LayerFilter[] = ['all', 'passengers', 'cargo', 'pressure'];

  return (
    <section className="menm" data-testid="middle-east-network-map" aria-label={isArabic ? 'خريطة شبكة الشرق الأوسط' : 'Middle East mobility network map'}>
      <div className="menm__toolbar">
        <div className="menm__heading">
          <div className="menm__eyebrow"><Globe2 size={14} /> {isArabic ? 'ممرات إقليمية مترابطة' : 'CONNECTED REGIONAL CORRIDORS'}</div>
          <h2>{isArabic ? 'شبكة الشرق الأوسط' : 'Middle East Network'}</h2>
          <p>{isArabic ? 'مراكز إقليمية واضحة، ومسارات مضيئة عند وصول بياناتها من الخدمة.' : 'Regional hubs stay visible; corridor links illuminate only when returned by the service.'}</p>
        </div>
        <div className="menm__toolbar-meta">
          <span data-testid="middle-east-map-status" className={'menm__status ' + (source === 'server' ? 'is-live' : 'is-fallback')}>
            <span className="menm__status-dot" />
            {statusLabel}
          </span>
          <span className="menm__market-count">{isArabic ? '١٥ سوقاً إقليمياً' : '15 regional markets'}</span>
        </div>
      </div>

      <div className="menm__filters" role="group" aria-label={isArabic ? 'تصفية طبقات الخريطة' : 'Map layer filters'}>
        {filters.map(item => (
          <button
            key={item}
            type="button"
            className={'menm__filter ' + (filter === item ? 'is-active' : '')}
            aria-pressed={filter === item}
            onClick={() => setFilter(item)}
          >
            {isArabic ? LAYER_COPY[item].ar : LAYER_COPY[item].en}
          </button>
        ))}
        <div className="menm__map-style" role="group" aria-label={isArabic ? 'نمط الخريطة' : 'Map style'}>
          <button type="button" aria-pressed={mapStyle === 'dark'} className={mapStyle === 'dark' ? 'is-active' : ''} onClick={() => setMapStyle('dark')}>
            {isArabic ? 'داكنة' : 'Dark'}
          </button>
          <button type="button" aria-pressed={mapStyle === 'terrain'} className={mapStyle === 'terrain' ? 'is-active' : ''} onClick={() => setMapStyle('terrain')}>
            {isArabic ? 'تضاريس' : 'Terrain'}
          </button>
        </div>
      </div>

      <div className="menm__stage" data-testid="middle-east-map-stage">
        <div ref={mapElementRef} className="menm__map" role="region" aria-label={isArabic ? 'خريطة تفاعلية لمراكز ومسارات الشرق الأوسط' : 'Interactive map of Middle East hubs and corridors'} />
        {!mapReady && !mapError && (
          <div className="menm__loading" role="status">
            <Globe2 size={24} />
            <span>{isArabic ? 'جارٍ تحميل خريطة المنطقة…' : 'Loading regional map…'}</span>
          </div>
        )}
        {mapError && (
          <div className="menm__loading is-error" role="alert">
            <Globe2 size={24} />
            <span>{isArabic ? 'تعذر تحميل محرك الخريطة. أعد تحميل الصفحة للمحاولة مجدداً.' : 'The map engine could not load. Reload the page to try again.'}</span>
          </div>
        )}
        <div className="menm__stage-topline">
          <span><Layers3 size={13} /> {isArabic ? 'مراكز المدن' : 'CITY HUBS'}</span>
          <button type="button" onClick={resetRegion} aria-label={isArabic ? 'إعادة عرض المنطقة كاملة' : 'Recenter on the Middle East'}>
            <RotateCcw size={14} /> {isArabic ? 'إعادة التوسيط' : 'Recenter'}
          </button>
        </div>
        <div className="menm__legend">
          <span><i className="menm__legend-dot is-core" /> {isArabic ? 'مركز واصل' : 'Wasel core'}</span>
          <span><i className="menm__legend-dot is-market" /> {isArabic ? 'سوق إقليمي' : 'Regional market'}</span>
          <span><i className="menm__legend-line" /> {isArabic ? 'ممر من الخدمة' : 'Service corridor'}</span>
          <span><i className="menm__legend-line is-pressure" /> {isArabic ? 'طلب مرتفع' : 'High demand'}</span>
        </div>
      </div>

      <div className="menm__footnote">
        {isArabic
          ? 'مراكز الأسواق توضح نطاق المنطقة ولا تعني توفر خدمة محلية. الخطوط تمثل ممرات واردة من الخدمة فقط، وروابطها التخطيطية ليست مسارات ملاحة.'
          : 'Market hubs show the regional footprint, not local service availability. Lines appear only for service-provided corridors; their curved links are schematic, not navigation directions.'}
      </div>

      {selectedCorridor && (
        <div className="menm__selection" aria-live="polite">
          <div>
            <span>{isArabic ? 'الممر المختار' : 'SELECTED CORRIDOR'}</span>
            <strong>
              {isArabic
                ? (resolveHub(selectedCorridor.corridor.origin)?.cityAr ?? selectedCorridor.corridor.origin) + ' ↔ ' + (resolveHub(selectedCorridor.corridor.destination)?.cityAr ?? selectedCorridor.corridor.destination)
                : selectedCorridor.corridor.origin + ' ↔ ' + selectedCorridor.corridor.destination}
            </strong>
          </div>
          <div className="menm__selection-metrics">
            <b>{selectedCorridor.seats_available} <small>{isArabic ? 'مقعد' : 'seats'}</small></b>
            <b>{selectedCorridor.cargo_available_kg} <small>kg {isArabic ? 'شحن' : 'cargo'}</small></b>
            <b>{Math.round(selectedCorridor.utilization * 100)}% <small>{isArabic ? 'استخدام' : 'utilization'}</small></b>
          </div>
        </div>
      )}

      {source === 'server' && mappedCorridors.length === 0 && (
        <p className="menm__empty-note">
          {filter === 'all'
            ? (isArabic
                ? 'لا توجد ممرات إقليمية قابلة للرسم في البيانات الحالية. ستبقى مراكز الأسواق مرجعاً جغرافياً فقط.'
                : 'The current service feed has no mappable regional corridors yet. Market hubs remain geographic references only.')
            : (isArabic
                ? 'لا توجد ممرات مطابقة لطبقة التصفية المختارة في البيانات الحالية.'
                : 'No corridors in the current service feed match this layer filter.')}
        </p>
      )}
    </section>
  );
}

export default MiddleEastNetworkMap;
