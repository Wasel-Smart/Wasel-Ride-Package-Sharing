/**
 * LiveTripTracking - Real-time trip progress screen
 *
 * ✅ Animated progress tracker
 * ✅ Supabase-backed trip presence tracking
 * ✅ Bilingual (EN / AR)
 * ✅ Emergency SOS button
 * ✅ Share location with trusted contact
 * ✅ Chat & call driver
 * ✅ Full dark Wasel design system
 */

import { Suspense, lazy, useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Navigation,
  Phone,
  MessageSquare,
  Shield,
  Share2,
  ChevronDown,
  ChevronUp,
  Star,
  AlertTriangle,
  CheckCircle,
  Brain,
  Leaf,
  X,
  Copy,
  XCircle,
  ThumbsUp,
} from 'lucide-react';
import { Button } from './ui/button';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import type { WaselMapProps } from './WaselMap';
import { toast } from 'sonner';
import { useNavigate } from 'react-router';
import { WaselBadge } from './wasel-ui/WaselBadge';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { activeTripAPI } from '../services/activeTrip';
import { bookingsAPI } from '../services/bookings';
import { ratingsService } from '../services/ratings';
import { subscribeToLiveTripPresence, type LiveTripSnapshot } from '../services/liveTripTracking';
import { subscribeToDriverLocation, type DriverFix } from '../services/realtimeHub';
import { getAuthDetails } from '../services/core';
import { shareContent } from '../hooks/useShare';
import { useLocalAuth } from '../contexts/LocalAuth';
import { tx } from '../locales/tx';
import { buildEdgeFunctionUrl } from '../utils/edgeFunctionConfig';
import { getSupabaseUrl } from '../utils/supabase/info';

const WaselMap = lazy(async () => {
  const mod = await import('./WaselMap');
  return { default: mod.WaselMap };
});

// ─── Trip data ────────────────────────────────────────────────────────────────

const DEFAULT_TRIP = {
  id: 'WA-9124',
  from: '7th Circle, Amman',
  fromAr: 'الدوار السابع، عمّان',
  fromCoord: { lat: 31.9562, lng: 35.8637 },
  to: 'University of Jordan',
  toAr: 'جامعة الأردن',
  toCoord: { lat: 32.0156, lng: 35.8696 },
  driver: {
    id: 'driver-ahmad-khalil',
    name: 'Ahmad Khalil',
    nameAr: 'أحمد خليل',
    rating: 4.92,
    trips: 1847,
    img: 'https://i.pravatar.cc/150?u=ah-k',
    phone: '+962 7 7853 8619',
    initials: 'AK',
  },
  vehicle: { model: 'Toyota Corolla', color: 'White', plate: '50·12345', year: 2022 },
  price: 1.85,
  startedAt: '7:42 AM',
  estimatedArrival: '8:04 AM',
  totalDistanceKm: 9.4,
  passengers: 2,
  shareCode: 'WA-9124',
  status: 'en_route' as const,
};

const DEFAULT_WAYPOINTS = [
  { label: 'Pickup', coord: { lat: 31.9562, lng: 35.8637 } },
  { label: 'Tlaa Al Ali', coord: { lat: 31.9808, lng: 35.8436 } },
  { label: 'Khalda', coord: { lat: 31.9976, lng: 35.8579 } },
  { label: 'University of Jordan', coord: { lat: 32.0156, lng: 35.8696 } },
];

// ─── Progress timeline ──────────────────────────────────────────────────────

function ProgressTimeline({
  progress,
  waypoints,
}: {
  progress: number;
  waypoints: Array<{ label: string }>;
}) {
  const activeIndex = Math.min(
    Math.max(Math.floor((progress / 100) * Math.max(waypoints.length - 1, 1)), 0),
    Math.max(waypoints.length - 1, 0),
  );
  return (
    <div className="flex items-start gap-2">
      {waypoints.map((wp, i) => {
        const reached = progress >= (i / Math.max(waypoints.length - 1, 1)) * 100;
        return (
          <div key={i} className="flex flex-col items-center flex-1">
            <div
              className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${
                reached
                  ? 'bg-primary border-primary shadow-md shadow-primary/30'
                  : 'bg-background border-border'
              }`}
            >
              {reached ? (
                <CheckCircle className="w-3.5 h-3.5 text-white" />
              ) : i === activeIndex ? (
                <motion.div
                  className="w-2 h-2 rounded-full bg-primary"
                  animate={{ scale: [1, 1.4, 1] }}
                  transition={{ duration: 1.5, repeat: Infinity }}
                />
              ) : (
                <div className="w-2 h-2 rounded-full bg-border" />
              )}
            </div>
            <div className="mt-1 text-center px-0.5">
              <p className="text-[9px] leading-tight font-medium" style={{ color: 'var(--muted-foreground)' }}>{wp.label}</p>
            </div>
            {i < waypoints.length - 1 && <div className="absolute" style={{ display: 'none' }} />}
          </div>
        );
      })}
    </div>
  );
}

// ─── ETA card ─────────────────────────────────────────────────────────────────

function ETACard({
  eta,
  timeLeft,
  totalDistanceKm,
  price,
  telemetryFresh,
}: {
  eta: string;
  timeLeft: number;
  totalDistanceKm: number;
  price: number;
  telemetryFresh: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="text-center bg-primary/10 border border-primary/20 rounded-2xl px-4 py-2.5 flex-shrink-0">
        <div className="text-2xl font-bold text-primary">
          {timeLeft}
          {tx('liveTripTracking.m')}
        </div>
        <div className="text-[10px]" style={{ color: 'var(--muted-foreground)' }}>{tx('liveTripTracking.to_arrive')}</div>
      </div>
      <div className="flex-1">
        <div className="text-white font-bold">
          {tx('liveTripTracking.eta')}
          {eta}
        </div>
        <div className="text-xs mt-0.5" style={{ color: 'var(--muted-foreground)' }}>
          {totalDistanceKm.toFixed(1)} {tx('liveTripTracking.km_total')}
          {price.toFixed(3)} JOD
        </div>
        <div className="flex items-center gap-1 mt-1">
          <Leaf className="w-3 h-3 text-[var(--wasel-brand-lime)]" />
          <span className="text-[10px] text-[var(--wasel-brand-lime)]">
            {telemetryFresh ? 'Live telemetry active' : 'Waiting for fresh telemetry'}
          </span>
        </div>
      </div>
    </div>
  );
}

function LiveMapLoader() {
  return (
    <div className="flex h-full min-h-[320px] items-center justify-center bg-[var(--wasel-brand-ink)] text-sm text-[var(--muted-foreground)]">
      {tx('liveTripTracking.loading_map')}
    </div>
  );
}

function LiveMap(props: WaselMapProps) {
  return (
    <Suspense fallback={<LiveMapLoader />}>
      <WaselMap {...props} />
    </Suspense>
  );
}

// ─── SOS dialog ───────────────────────────────────────────────────────────────

// Jordan's unified emergency number. Verify against the Public Security Directorate before release.
const EMERGENCY_NUMBER = '911';

function SOSDialog({ open, onClose, tripId, driverPosition }: { open: boolean; onClose: () => void; tripId?: string | null; driverPosition?: { lat: number; lng: number } | null }) {
  const [confirmed, setConfirmed] = useState(false);

  const handleSOS = async () => {
    setConfirmed(true);
    let sent = false;
    try {
      const supabaseUrl = getSupabaseUrl();
      const edgeUrl = buildEdgeFunctionUrl(supabaseUrl, undefined, '/safety/sos');
      // The alert must be attributable to the rider. Never block an SOS if auth lookup fails.
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      try {
        const { token } = await getAuthDetails();
        if (token) {headers.Authorization = `Bearer ${token}`;}
      } catch {
        /* send anyway */
      }
      const response = await fetch(edgeUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tripId,
          lat: driverPosition?.lat,
          lng: driverPosition?.lng,
          description: 'SOS emergency alert triggered by user from live trip tracking',
        }),
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `HTTP ${response.status}`);
      }
      sent = true;
      toast.success('🚨 Emergency alert sent! Help is on the way.');
    } catch (error) {
      toast.error('Failed to send emergency alert. Please try again or call emergency services directly.');
      console.error('SOS dispatch failed:', error);
    }
    if (sent) {
      setTimeout(() => {
        onClose();
        setConfirmed(false);
      }, 2000);
    } else {
      // Keep the dialog open so the rider can retry immediately.
      setConfirmed(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ scale: 0.8, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.8, y: 20 }}
            className="w-full max-w-sm bg-card border border-red-500/30 rounded-3xl p-6 text-center shadow-2xl shadow-red-500/20"
          >
            <div className="w-16 h-16 rounded-full bg-red-500/10 border-2 border-red-500/30 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-8 h-8 text-red-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-1">
              {tx('liveTripTracking.emergency_sos')}
            </h3>
            <p className="text-red-400 font-semibold mb-1">طوارئ</p>
            <p className="text-[#95b2c9] text-sm mb-6">
              {tx(
                'liveTripTracking.this_will_alert_wasel_s_safety_team_and_share_your_live_location_with_emergency_contacts',
              )}
            </p>

            {!confirmed ? (
              <div className="space-y-3">
                <Button
                  onClick={() => { void handleSOS(); }}
                  className="w-full bg-red-500 hover:bg-red-600 text-white font-bold h-12 rounded-xl shadow-lg shadow-red-500/20"
                >
                  <AlertTriangle className="w-4 h-4 mr-2" />
                  {tx('liveTripTracking.send_emergency_alert')}
                </Button>
                <Button
                  onClick={() => { void onClose(); }}
                  variant="ghost"
                  className="w-full text-[#95b2c9] hover:text-white rounded-xl h-10"
                >
                  {tx('liveTripTracking.cancel')}
                </Button>
                <a
                  href={`tel:${EMERGENCY_NUMBER}`}
                  className="block w-full rounded-xl border border-red-500/30 py-2.5 text-sm font-bold text-red-300 hover:bg-red-500/10"
                >
                  Call emergency services ({EMERGENCY_NUMBER})
                </a>
              </div>
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center gap-3"
              >
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                  className="w-10 h-10 border-2 border-red-400 border-t-transparent rounded-full"
                />
                <p className="text-red-400 font-bold">{tx('liveTripTracking.sending_alert')}</p>
              </motion.div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── Post-trip Rating Sheet ────────────────────────────────────────────────────

const EMOJI_RATINGS = [
  { stars: 1, emoji: '😞', label: 'Poor', labelAr: 'سيء' },
  { stars: 2, emoji: '😕', label: 'Fair', labelAr: 'مقبول' },
  { stars: 3, emoji: '😐', label: 'OK', labelAr: 'جيد' },
  { stars: 4, emoji: '😊', label: 'Good', labelAr: 'جيد جداً' },
  { stars: 5, emoji: '🤩', label: 'Excellent', labelAr: 'ممتاز' },
];

function TripRatingSheet({
  open,
  driverName,
  driverImg,
  driverInitials,
  fare,
  onSubmit,
  onSkip,
}: {
  open: boolean;
  driverName: string;
  driverImg: string;
  driverInitials: string;
  fare: string;
  onSubmit: (stars: number, comment: string) => void;
  onSkip: () => void;
}) {
  const [stars, setStars] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const active = hovered || stars;
  const emojiData = EMOJI_RATINGS[active - 1];

  const handleSubmit = async () => {
    if (!stars) {
      toast.error('Please select a rating first.');
      return;
    }
    setSubmitting(true);
    await onSubmit(stars, comment);
    setSubmitting(false);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end justify-center"
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="w-full max-w-lg bg-card border border-border rounded-t-3xl p-6 space-y-5 shadow-2xl"
          >
            {/* Handle */}
            <div className="w-10 h-1 bg-border rounded-full mx-auto -mt-1" />

            {/* Header */}
            <div className="flex items-center gap-3">
              <Avatar className="w-14 h-14 border-2 border-primary/20">
                <AvatarImage src={driverImg} />
                <AvatarFallback className="bg-muted text-white font-bold">
                  {driverInitials}
                </AvatarFallback>
              </Avatar>
              <div>
                <h2 className="text-lg font-bold text-white">
                  {tx('liveTripTracking.rate_your_ride')}
                </h2>
                <p className="text-[#95b2c9] text-sm">
                  {tx('liveTripTracking.with')}
                  <span className="text-primary font-semibold">{driverName}</span>
                  <span className="text-[#7a9ab5] mx-1.5">·</span>
                  <span className="text-[var(--wasel-brand-lime)] font-semibold">{fare} JOD</span>
                </p>
              </div>
            </div>

            {/* Star row */}
            <div className="flex justify-center gap-3">
              {EMOJI_RATINGS.map(({ stars: s, emoji }) => (
                <button
                  key={s}
                  onMouseEnter={() => setHovered(s)}
                  onMouseLeave={() => setHovered(0)}
                  onClick={() => { void setStars(s); }}
                  className="flex flex-col items-center gap-1 group"
                >
                  <motion.div
                    animate={{ scale: active === s ? 1.25 : 1 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 18 }}
                    className="text-3xl select-none"
                  >
                    {emoji}
                  </motion.div>
                  {[1, 2, 3, 4, 5].indexOf(s) >= 0 && (
                    <Star
                      className={`w-4 h-4 transition-colors ${
                        s <= active ? 'fill-[var(--wasel-gold)] text-[var(--wasel-gold)]' : 'text-border'
                      }`}
                    />
                  )}
                </button>
              ))}
            </div>

            {/* Emoji label */}
            <AnimatePresence mode="wait">
              {emojiData && (
                <motion.div
                  key={emojiData.label}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  className="text-center"
                >
                  <span className="text-white font-bold">{emojiData.label}</span>
                  <span className="text-[#95b2c9] ml-2 text-sm" dir="rtl">
                    {emojiData.labelAr}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Comment box */}
            <div>
              <textarea
                value={comment}
                onChange={e => setComment(e.target.value)}
                placeholder={tx('liveTripTracking.add_a_comment_optional')}
                rows={2}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-sm text-[#c4dcee] placeholder:text-[#7a9ab5] focus:outline-none focus:border-primary/30 resize-none"
              />
            </div>

            {/* Actions */}
            <div className="flex gap-3">
              <Button
                variant="ghost"
                className="flex-1 h-11 border border-border text-[#95b2c9] hover:text-white rounded-xl"
                onClick={() => { void onSkip(); }}
                disabled={submitting}
              >
                {tx('liveTripTracking.skip')}
              </Button>
              <Button
                className="flex-1 h-11 bg-primary hover:bg-primary/90 text-white font-bold rounded-xl shadow-lg shadow-primary/20 disabled:opacity-60"
                onClick={() => { void handleSubmit(); }}
                disabled={submitting || !stars}
              >
                {submitting ? (
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                    className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full mr-2"
                  />
                ) : (
                  <ThumbsUp className="w-4 h-4 mr-2" />
                )}
                {tx('liveTripTracking.submit_rating')}
              </Button>
            </div>

            {/* Loyalty nudge */}
            <p className="text-center text-[11px] text-[#7a9ab5]">
              {tx('liveTripTracking.ratings_earn_you')}{' '}
              <span className="text-[var(--wasel-gold)] font-semibold">
                {tx('liveTripTracking.10_wasel_points')}
              </span>{' '}
              {tx('liveTripTracking.toward_gold_tier')}
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── Cancel Trip Confirmation ──────────────────────────────────────────────────

function CancelConfirmDialog({
  open,
  onClose,
  onConfirm,
  cancelling,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  cancelling: boolean;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ scale: 0.88, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.88, y: 20 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="w-full max-w-sm bg-card border border-border rounded-3xl p-6 text-center shadow-2xl"
          >
            <div className="w-14 h-14 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center mx-auto mb-4">
              <XCircle className="w-7 h-7 text-red-400" />
            </div>
            <h3 className="text-lg font-bold text-white mb-1">
              {tx('liveTripTracking.cancel_this_ride')}
            </h3>
            <p className="text-red-400 text-sm font-medium mb-1" dir="rtl">
              إلغاء هذه الرحلة؟
            </p>
            <p className="text-[#95b2c9] text-xs mb-6">
              {tx(
                'liveTripTracking.the_driver_has_already_been_dispatched_a_cancellation_fee_may_apply',
              )}
            </p>
            <div className="flex gap-3">
              <Button
                variant="ghost"
                className="flex-1 h-11 border border-border text-[#95b2c9] hover:text-white rounded-xl"
                onClick={() => { void onClose(); }}
                disabled={cancelling}
              >
                {tx('liveTripTracking.keep_ride')}
              </Button>
              <Button
                className="flex-1 h-11 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 font-bold rounded-xl disabled:opacity-60"
                onClick={() => { void onConfirm(); }}
                disabled={cancelling}
              >
                {cancelling ? (
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                    className="w-4 h-4 border-2 border-red-400/30 border-t-red-400 rounded-full"
                  />
                ) : (
                  'Cancel Ride'
                )}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── Main component ────────────────────────────────────────────────────────────

export function LiveTripTracking() {
  const navigate = useNavigate();
  const { user } = useLocalAuth();
  const { notifyDriverApproaching, notifyDriverArrived, notifyTripStarted, notifyTripCompleted } =
    usePushNotifications();
  const [liveTrip, setLiveTrip] = useState<LiveTripSnapshot | null>(null);
  const [tripLoaded, setTripLoaded] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [showSOS, setShowSOS] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showRating, setShowRating] = useState(false);
  const [aiTip, setAiTip] = useState(true);
  const trip = liveTrip ?? DEFAULT_TRIP;
  const waypoints = liveTrip?.waypoints ?? DEFAULT_WAYPOINTS;
  const progress = liveTrip?.progress ?? 0;
  const timeLeft = liveTrip?.timeLeftMinutes ?? 0;
  const driverPhoneDigits = trip.driver.phone.replace(/[^\d]/g, '');

  // Track which milestones we've already notified about
  const notifiedRef = useRef({
    approaching: false,
    arrived: false,
    started: false,
    completed: false,
  });

  useEffect(() => {
    if (!user?.id) {
      setLiveTrip(null);
      setTripLoaded(true);
      return () => {};
    }

    const unsubscribe = subscribeToLiveTripPresence(user.id, snapshot => {
      setLiveTrip(snapshot);
      setTripLoaded(true);
    });

    return unsubscribe;
  }, [user?.id]);

  // Live driver position over realtime broadcast; the snapshot position is the fallback.
  const [liveFix, setLiveFix] = useState<DriverFix | null>(null);
  const liveTripId = liveTrip?.tripId;
  useEffect(() => {
    setLiveFix(null);
    if (!liveTripId) {return undefined;}
    return subscribeToDriverLocation(liveTripId, setLiveFix);
  }, [liveTripId]);

  // Push notification milestones
  useEffect(() => {
    // ~30% → driver approaching pickup
    if (progress >= 30 && !notifiedRef.current.approaching) {
      notifiedRef.current.approaching = true;
      notifyDriverApproaching(trip.driver.name);
    }
    // ~45% → driver arrived at pickup
    if (progress >= 45 && !notifiedRef.current.arrived) {
      notifiedRef.current.arrived = true;
      notifyDriverArrived(trip.driver.name);
    }
    // ~50% → trip started
    if (progress >= 50 && !notifiedRef.current.started) {
      notifiedRef.current.started = true;
      notifyTripStarted();
    }
    // ~90% → arriving soon
    if (progress >= 90 && !notifiedRef.current.completed) {
      notifiedRef.current.completed = true;
      notifyTripCompleted(trip.price.toFixed(3));
    }
  }, [
    notifyDriverApproaching,
    notifyDriverArrived,
    notifyTripCompleted,
    notifyTripStarted,
    progress,
    trip.driver.name,
    trip.price,
  ]);

  // Auto-complete at 100% → show rating sheet instead of immediately navigating
  useEffect(() => {
    if ((trip.status === 'completed' || progress >= 100) && !showRating) {
      activeTripAPI.clearActiveTrip().catch(() => {});
      // Brief delay so the "You've Arrived" overlay can be seen, then show rating
      const t = setTimeout(() => setShowRating(true), 2500);
      return () => clearTimeout(t);
    }
  }, [progress, showRating, trip.status]);

  const handleRatingSubmit = useCallback(
    async (stars: number, comment: string) => {
      try {
        await ratingsService.submitTripReview({
          reviewee_id: trip.driver.id,
          role: 'driver',
          overall_rating: stars,
          comment,
          trip_id: liveTrip?.tripId ?? trip.shareCode,
        });
      } catch {
        toast.error('We could not save your rating. Please try again. · تعذر حفظ تقييمك، حاول مرة أخرى.');
        return;
      }
      toast.success('Thanks for rating! · شكراً على تقييمك');
      setShowRating(false);
      navigate('/app/my-trips');
    },
    [liveTrip?.tripId, navigate, trip.driver.id, trip.shareCode],
  );

  const handleRatingSkip = useCallback(() => {
    setShowRating(false);
    navigate('/app/my-trips');
  }, [navigate]);

  const handleCancelConfirm = useCallback(async () => {
    setCancelling(true);
    try {
      if ( liveTrip?.bookingId ) {
        await bookingsAPI.updateBookingStatus( liveTrip.bookingId, 'cancelled' );
      }
      await activeTripAPI.clearActiveTrip();
      setShowCancel( false );
      toast.info( 'Ride cancelled' );
      navigate( '/app/dashboard' );
    } catch ( error ) {
      toast.error( 'Could not cancel this ride', {
        description: error instanceof Error ? error.message : 'Please retry or contact support.',
      } );
    } finally {
      setCancelling( false );
    }
  }, [ liveTrip?.bookingId, navigate ]);

  const copyShareCode = useCallback(() => {
    navigator.clipboard?.writeText(trip.shareCode).then(() => {
      toast.success('Safety code copied!');
    });
  }, [trip.shareCode]);

  if (!tripLoaded) {
    return (
      <div className="flex min-h-[calc(100dvh-4rem)] items-center justify-center bg-background p-6">
        <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10">
            <Navigation className="h-7 w-7 animate-pulse text-primary" />
          </div>
          <h2 className="text-xl font-bold text-white">
            {tx('liveTripTracking.loading_live_trip')}
          </h2>
          <p className="mt-2 text-sm text-[#95b2c9]">
            {tx(
              'liveTripTracking.wasel_is_checking_the_active_booking_and_driver_telemetry_for_this_account',
            )}
          </p>
        </div>
      </div>
    );
  }

  if (!liveTrip) {
    return (
      <div className="flex min-h-[calc(100dvh-4rem)] items-center justify-center bg-background p-6">
        <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10">
            <Navigation className="h-7 w-7 text-primary" />
          </div>
          <h2 className="text-xl font-bold text-white">
            {tx('liveTripTracking.no_active_trip_right_now')}
          </h2>
          <p className="mt-2 text-sm text-[#95b2c9]">
            {tx(
              'liveTripTracking.live_tracking_appears_here_once_a_confirmed_trip_starts_streaming_location_updates_from_the_driver',
            )}
          </p>
          <Button
            className="mt-6 h-11 rounded-xl px-5 font-semibold"
            onClick={() => { void navigate('/app/my-trips'); }}
          >
            {tx('liveTripTracking.open_my_trips')}
          </Button>
        </div>
      </div>
    );
  }

  const arrived = trip.status === 'completed' || progress >= 100;
  const currentLegIndex = Math.min(
    Math.max(Math.floor((progress / 100) * (waypoints.length - 1)), 0),
    Math.max(waypoints.length - 2, 0),
  );
  const currentLegProgress = (progress / 100) * Math.max(waypoints.length - 1, 1) - currentLegIndex;
  const currentStart = waypoints[currentLegIndex]?.coord ?? trip.fromCoord;
  const currentEnd = waypoints[currentLegIndex + 1]?.coord ?? trip.toCoord;
  const fallbackDriverPosition = {
    lat:
      currentStart.lat +
      (currentEnd.lat - currentStart.lat) * Math.max(0, Math.min(currentLegProgress, 1)),
    lng:
      currentStart.lng +
      (currentEnd.lng - currentStart.lng) * Math.max(0, Math.min(currentLegProgress, 1)),
  };
  const freshLiveFix = liveFix && Date.now() - liveFix.ts < 30_000 ? liveFix : null;
  const driverPosition = freshLiveFix
    ? { lat: freshLiveFix.lat, lng: freshLiveFix.lng }
    : (liveTrip?.driverPosition ?? fallbackDriverPosition);
  const mapCenter = driverPosition;
  const mapRoute = waypoints.map(waypoint => ({
    lat: waypoint.coord.lat,
    lng: waypoint.coord.lng,
    label: waypoint.label,
  }));
  const mapMarkers = [
    { lat: trip.fromCoord.lat, lng: trip.fromCoord.lng, label: 'Pickup', type: 'pickup' as const },
    {
      lat: driverPosition.lat,
      lng: driverPosition.lng,
      label: 'Driver',
      type: 'waypoint' as const,
    },
    { lat: trip.toCoord.lat, lng: trip.toCoord.lng, label: 'Dropoff', type: 'dropoff' as const },
  ];

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100dvh-4rem)] bg-background relative">
      {/* ── MAP ── */}
      <div className="flex-1 relative">
        <LiveMap
          className="w-full h-full"
          center={mapCenter}
          zoom={13}
          route={mapRoute}
          markers={mapMarkers}
          showTraffic
          showMosques
          showRadars
        />

        {/* Live badge overlay */}
        <div className="absolute top-4 left-4 z-10 flex flex-wrap items-center gap-2">
          <WaselBadge variant="live" label={tx('liveTripTracking.live_tracking')} />
          <div className="rounded-full border border-[var(--wasel-brand-cyan)]/20 bg-[#050B12]/70 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md">
            {trip.from} {tx('liveTripTracking.to')}
            {trip.to}
          </div>
          <div className="rounded-full border border-white/10 bg-[#050B12]/70 px-3 py-1.5 text-[11px] font-semibold text-[#66E0FF] backdrop-blur-md">
            {tx('liveTripTracking.driver_near')}{' '}
            {waypoints[Math.min(currentLegIndex + 1, waypoints.length - 1)]?.label ?? trip.to}
          </div>
          {liveTrip && !liveTrip.telemetryFresh ? (
            <div className="rounded-full border border-[var(--wasel-gold)]/20 bg-[#050B12]/70 px-3 py-1.5 text-[11px] font-semibold text-amber-300 backdrop-blur-md">
              {tx('liveTripTracking.waiting_for_fresh_gps_heartbeat')}
            </div>
          ) : null}
        </div>

        {/* Progress bar overlay */}
        <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-muted">
          <motion.div
            className="h-full bg-gradient-to-r from-primary to-cyan-400"
            style={{ width: `${progress}%` }}
            transition={{ duration: 0.5 }}
          />
        </div>

        {/* Arrived overlay */}
        <AnimatePresence>
          {arrived && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="absolute inset-0 bg-primary/20 backdrop-blur-sm flex items-center justify-center z-20"
            >
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 300 }}
                className="bg-card border border-primary/30 rounded-3xl p-8 text-center shadow-2xl"
              >
                <CheckCircle className="w-16 h-16 text-primary mx-auto mb-3" />
                <h2 className="text-2xl font-bold text-white">
                  {tx('liveTripTracking.you_ve_arrived')}
                </h2>
                <p className="text-primary font-semibold mt-1">وصلت إلى وجهتك</p>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ── INFO PANEL ── */}
      <div className="w-full lg:w-96 bg-background border-t lg:border-t-0 lg:border-l border-border flex flex-col overflow-y-auto">
        {/* Trip ID bar */}
        <div className="px-4 py-2.5 border-b border-border bg-card flex items-center justify-between">
          <div className="flex items-center gap-2">
            <motion.div
              className="w-2 h-2 rounded-full bg-primary"
              animate={{ scale: [1, 1.5, 1], opacity: [1, 0.4, 1] }}
              transition={{ duration: 1.5, repeat: Infinity }}
            />
            <span className="text-sm text-white font-bold">
              {tx('liveTripTracking.trip')}
              {liveTrip?.tripId ?? trip.shareCode}
            </span>
          </div>
          <button
            onClick={() => { void navigate(-1); }}
            className="text-[#95b2c9] hover:text-white transition-colors"
            aria-label="Close trip tracking"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 p-4 space-y-4 overflow-y-auto">
          {/* ETA */}
          <ETACard
            eta={trip.estimatedArrival}
            timeLeft={Math.round(timeLeft)}
            totalDistanceKm={trip.totalDistanceKm}
            price={trip.price}
            telemetryFresh={liveTrip?.telemetryFresh ?? false}
          />

          {/* Progress bar */}
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-[#95b2c9]">
              <span>{tx('liveTripTracking.trip_progress')}</span>
              <span className="text-primary font-semibold">{Math.round(progress)}%</span>
            </div>
            <div className="w-full h-2.5 bg-muted rounded-full overflow-hidden">
              <motion.div
                className="h-full bg-gradient-to-r from-primary to-cyan-400 rounded-full"
                style={{ width: `${progress}%` }}
                transition={{ duration: 0.5 }}
              />
            </div>
          </div>

          {/* Waypoints */}
          <div className="relative">
            <ProgressTimeline progress={progress} waypoints={waypoints} />
          </div>

          {/* Driver card */}
          <div className="rounded-2xl bg-card border border-border p-3">
            <div className="flex items-center gap-3">
              <Avatar className="w-12 h-12 border-2 border-primary/20">
                <AvatarImage src={trip.driver.img} />
                <AvatarFallback className="bg-muted text-white">
                  {trip.driver.initials}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-white font-bold text-sm">{trip.driver.name}</span>
                  <Shield className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                </div>
                <p className="text-xs text-[#95b2c9]">
                  {trip.vehicle.model} · {trip.vehicle.plate}
                </p>
                <div className="flex items-center gap-1 mt-0.5">
                  <Star className="w-3 h-3 text-[var(--wasel-gold)] fill-current" />
                  <span className="text-xs text-[var(--wasel-gold)] font-semibold">{trip.driver.rating}</span>
                  <span className="text-xs text-[#7a9ab5]">
                    · {trip.driver.trips.toLocaleString()} {tx('liveTripTracking.trips')}
                  </span>
                </div>
              </div>
              {/* Quick contact */}
              <div className="flex gap-1.5 flex-shrink-0">
                <button
                  onClick={() => {
                    window.open(`tel:${trip.driver.phone}`, '_self');
                    toast.info(`Calling ${trip.driver.name}…`);
                  }}
                  className="w-9 h-9 rounded-xl bg-background border border-border flex items-center justify-center text-[#95b2c9] hover:text-primary hover:border-primary/30 transition-all"
                  aria-label={`Call ${trip.driver.name}`}
                >
                  <Phone className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => {
                    window.open(
                      `https://wa.me/${driverPhoneDigits}?text=${encodeURIComponent(`Hi ${trip.driver.name}, I'm on trip ${liveTrip?.tripId ?? trip.shareCode} with Wasel.`)}`,
                      '_blank',
                      'noopener,noreferrer',
                    );
                  }}
                  className="w-9 h-9 rounded-xl bg-background border border-border flex items-center justify-center text-[#95b2c9] hover:text-cyan-400 hover:border-cyan-400/30 transition-all"
                  aria-label={`Message ${trip.driver.name} on WhatsApp`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Safety code */}
          <button
            onClick={() => { void copyShareCode(); }}
            className="w-full flex items-center gap-2 bg-card border border-border rounded-xl px-3 py-2.5 hover:border-muted-foreground/30 transition-all group"
          >
            <Shield className="w-3.5 h-3.5 text-primary flex-shrink-0" />
            <span className="text-xs text-[#95b2c9] flex-1 text-left">
              {tx('liveTripTracking.safety_code')}
              <strong className="text-white font-mono">{trip.shareCode}</strong>
            </span>
            <Copy className="w-3.5 h-3.5 text-[#7a9ab5] group-hover:text-[#95b2c9] transition-colors" />
          </button>

          {/* Toggle trip details */}
          <button
            onClick={() => { void setShowDetails(!showDetails); }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-card border border-border text-sm text-[#95b2c9] hover:text-white transition-all"
          >
            <span>{tx('liveTripTracking.trip_details')}</span>
            {showDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          <AnimatePresence>
            {showDetails && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="rounded-xl bg-card border border-border overflow-hidden">
                  {[
                    { label: 'From', value: trip.from, valueAr: trip.fromAr },
                    { label: 'To', value: trip.to, valueAr: trip.toAr },
                    { label: 'Started', value: trip.startedAt },
                    { label: 'ETA', value: trip.estimatedArrival },
                    { label: 'Distance', value: `${trip.totalDistanceKm.toFixed(1)} km` },
                    { label: 'Passengers', value: `${trip.passengers}` },
                    { label: 'Fare', value: `${trip.price.toFixed(3)} JOD` },
                  ].map(({ label, value, valueAr }, i) => (
                    <div
                      key={label}
                      className={`flex justify-between items-start px-3 py-2 text-xs ${i > 0 ? 'border-t border-border' : ''}`}
                    >
                      <span className="text-[#95b2c9]">{label}</span>
                      <div className="text-right">
                        <span className="text-white">{value}</span>
                        {valueAr && (
                          <p className="text-[#7a9ab5] text-[10px]" dir="rtl">
                            {valueAr}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* AI tip */}
          <AnimatePresence>
            {aiTip && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: 30 }}
                className="flex items-start gap-2 bg-cyan-500/5 border border-cyan-500/10 rounded-xl px-3 py-2.5"
              >
                <Brain className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0 mt-0.5" />
                <p className="text-xs text-[#95b2c9] flex-1">
                  <span className="text-cyan-400 font-semibold">
                    {tx('liveTripTracking.ai_tip')}
                  </span>
                  {liveTrip?.telemetryFresh ? (
                    <>
                      {tx(
                        'liveTripTracking.your_driver_heartbeat_is_fresh_and_this_trip_is_tracking_live_against_the_route_corridor',
                      )}
                    </>
                  ) : (
                    <>
                      {tx(
                        'liveTripTracking.telemetry_is_catching_up_we_will_refresh_the_route_state_as_soon_as_the_next_gps_heartbeat_lands',
                      )}
                    </>
                  )}
                </p>
                <button
                  onClick={() => { void setAiTip(false); }}
                  className="text-[#95b2c9] hover:text-[#95b2c9]"
                >
                  <X className="w-3 h-3" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Bottom actions */}
        <div className="p-4 border-t border-border space-y-2.5 bg-background">
          <Button
            onClick={() =>
              shareContent({
                title: `Wasel Trip ${liveTrip?.tripId ?? trip.shareCode} — Live Location`,
                text: `Track my trip from ${trip.from} to ${trip.to} on Wasel. Safety code: ${trip.shareCode}`,
                url: `${window.location.origin}/track/${liveTrip?.tripId ?? trip.shareCode}`,
                successMessage: 'Live trip link copied!',
                successMessageAr: 'تم نسخ رابط الرحلة!',
              })
            }
            variant="ghost"
            className="w-full h-10 border border-border text-[#c4dcee] hover:text-white hover:border-muted-foreground/30 rounded-xl text-sm font-medium"
          >
            <Share2 className="w-3.5 h-3.5 mr-2" />
            {tx('liveTripTracking.share_live_location')}
          </Button>

          {/* Cancel ride — only shown while trip is not yet complete */}
          {!arrived && (
            <Button
              onClick={() => { void setShowCancel(true); }}
              variant="ghost"
              className="w-full h-10 border border-orange-500/20 text-orange-400 hover:bg-orange-500/5 hover:text-orange-300 hover:border-orange-500/40 rounded-xl text-sm font-medium"
            >
              <XCircle className="w-3.5 h-3.5 mr-2" />
              {tx('liveTripTracking.cancel_ride')}
            </Button>
          )}

          <Button
            onClick={() => { void setShowSOS(true); }}
            className="w-full h-10 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 hover:text-red-300 rounded-xl text-sm font-bold transition-all"
          >
            <AlertTriangle className="w-3.5 h-3.5 mr-2" />
            {tx('liveTripTracking.emergency_sos_2')}
          </Button>
        </div>
      </div>

      {/* SOS Dialog */}
      <SOSDialog
        open={showSOS}
        onClose={() => setShowSOS(false)}
        tripId={liveTrip?.tripId ?? trip.shareCode}
        driverPosition={driverPosition}
      />

      {/* Cancel Confirmation */}
      <CancelConfirmDialog
        open={showCancel}
        onClose={() => setShowCancel(false)}
        onConfirm={() => { void handleCancelConfirm(); }}
        cancelling={cancelling}
      />

      {/* Post-trip Rating Sheet */}
      <TripRatingSheet
        open={showRating}
        driverName={trip.driver.name}
        driverImg={trip.driver.img}
        driverInitials={trip.driver.initials}
        fare={trip.price.toFixed(3)}
        onSubmit={(stars, comment) => { void handleRatingSubmit(stars, comment); }}
        onSkip={handleRatingSkip}
      />
    </div>
  );
}

