/**
 * FindRidePage — pure render shell.
 *
 * All state, effects and business logic live in useFindRideController.
 * Layout uses .wsl-* CSS utility classes; inline style={} is limited to one-off spacing.
 */

import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Loader2, Search } from 'lucide-react';
import { PageShell, Protected, SectionHead } from '../../pages/waselServiceShared';
import { WaselButton, WaselInput, WaselSelect } from '../../components/wasel-ui';
import { CITIES } from '../../pages/waselCoreRideData';
import { getMovementPriceQuote } from '../../services/movementPricing';
import { BookingStatusBanners } from './components/BookingStatusBanners';
import { FindRideCard } from './components/FindRideCard';
import { FindRideTripDetailModal } from './components/FindRideTripDetailModal';
import { useFindRideController } from './hooks/useFindRideController';

const CITY_LABELS_AR: Record<string, string> = {
  Amman: 'عمّان',
  Aqaba: 'العقبة',
  Irbid: 'إربد',
  Zarqa: 'الزرقاء',
  'Dead Sea': 'البحر الميت',
  Karak: 'الكرك',
  Madaba: 'مادبا',
  Petra: 'البتراء',
  Jerash: 'جرش',
  Mafraq: 'المفرق',
  Salt: 'السلط',
};

function cityOptionLabel(city: string, ar: boolean): string {
  return ar ? CITY_LABELS_AR[city] ?? city : city;
}

export function FindRidePage() {
  const ctrl = useFindRideController();
  const {
    nav, ar, t, copy, DS,
    from, to, date, searched, setFrom, setTo, setDate, setSearched,
    inventoryLoading, inventoryError, setInventoryRefreshKey,
    results, sort, setSort,
    nearbyCorridors, demandStats,
    routeIntelligence, selectedSignal,
    bookedRideIds, selectedBooking, bookingInFlightId,
    searchError, bookingMessage, bookingMessageTone, bookingSuccess, waitlistMessage, retentionMessage,
    setBookingSuccess,
    handleSearch, handleOpenRide, handleBook, handleDemandCapture,
    getRideBookingStatus, openMyTrips, resolveSignalForRoute,
  } = ctrl;

  return (
    <Protected>
      <PageShell>
        <SectionHead
          emoji={<Search size={24} />}
          title={ar ? 'احجز مشوار' : 'Book a Ride'}
          sub={copy.pageSub}
          action={{ label: copy.pageAction, onClick: () => nav('/app/offer-ride') }}
        />

        {/* Active bookings banner */}
        {bookedRideIds.size > 0 && (
          <div className="wsl-banner-green">
            <div className="wsl-row">
              <CheckCircle2 size={16} color={DS.green} />
              <span style={{ color: 'var(--foreground)', fontSize: '0.84rem', fontWeight: 700 }}>
                {ar
                  ? `${bookedRideIds.size} ${bookedRideIds.size === 1 ? 'حجز نشط قيد التنفيذ' : 'حجوزات نشطة قيد التنفيذ'}`
                  : `${bookedRideIds.size} active booking${bookedRideIds.size > 1 ? 's' : ''} in progress`}
              </span>
            </div>
            <WaselButton onClick={() => { void openMyTrips(); }} variant="outline" size="sm">
              {ar ? 'عرض رحلاتي' : 'View in My Trips'}
            </WaselButton>
          </div>
        )}

        <>
            {/* Search card */}
            <div className="wsl-card" style={{ marginBottom: '1.375rem' }}>
              <div className="wsl-search-grid">
                {[
                  { label: t.from, value: from, setter: setFrom, key: 'from' as const },
                  { label: t.to,   value: to,   setter: setTo,   key: 'to'   as const },
                ].map(field => (
                  <div key={field.key}>
                    <label htmlFor={`find-ride-${field.key}`} className="wsl-label">{field.label}</label>
                    <WaselSelect
                      id={`find-ride-${field.key}`}
                      value={field.value}
                      onChange={field.setter}
                      options={CITIES.map(city => ({ value: city, label: cityOptionLabel(city, ar) }))}
                      containerStyle={{ gap: 0 }}
                      style={{ height: 46, paddingInlineStart: 42 }}
                    />
                  </div>
                ))}
                <div>
                  <label htmlFor="find-ride-date" className="wsl-label">{t.date}</label>
                  <WaselInput
                    id="find-ride-date"
                    type="date"
                    value={date}
                    onChange={setDate}
                    style={{ height: 46 }}
                  />
                </div>
              </div>

              {searchError && (
                <p role="alert" style={{ color: 'var(--destructive)', fontSize: '0.8rem', marginBottom: '0.5rem' }}>
                  {searchError}
                </p>
              )}

              <WaselButton data-testid="find-ride-search" onClick={handleSearch} fullWidth variant="primary">
                {inventoryLoading ? (
                  <span
                    role="status"
                    aria-label={t.searching}
                    style={{ display: 'inline-flex', alignItems: 'center' }}
                  >
                    <Loader2 size={18} className="animate-spin" />
                  </span>
                ) : (
                  <Search size={18} />
                )}
                {inventoryLoading ? t.searching : t.searchRides}
              </WaselButton>

              {inventoryError && (
                <div role="alert" className="wsl-banner-warn">
                  <span>
                    <strong>{copy.inventoryErrorTitle}.</strong> {copy.inventoryErrorDescription}
                  </span>
                  <WaselButton
                    type="button" variant="outline" size="sm"
                    disabled={inventoryLoading}
                    onClick={() => setInventoryRefreshKey(k => k + 1)}
                  >
                    {inventoryLoading ? t.searching : copy.retryInventory}
                  </WaselButton>
                </div>
              )}

  

            </div>

            <BookingStatusBanners
              bookingMessage={bookingMessage}
              bookingMessageTone={bookingMessageTone}
              bookingSuccess={bookingSuccess}
              retentionMessage={retentionMessage}
              onDismissSuccess={() => setBookingSuccess(null)}
              onOpenMyTrips={openMyTrips}
              openMyTripsLabel={t.openMyTrips}
              keepBrowsingLabel={t.keepBrowsing}
            />

            {/* Results header */}
            <div className="wsl-row-between" style={{ marginBottom: '1rem' }}>
              <h2 className="wsl-heading" style={{ fontSize: '0.95rem', margin: 0 }}>
                {searched
                  ? t.resultsTitle(from, to, results.length)
                  : t.popularRoutesTitle(results.length)}
              </h2>
              {selectedSignal && (
                <div className="wsl-micro">
                  {t.bestPrice(selectedSignal.priceQuote.finalPriceJod)} · {t.nextDeparture(selectedSignal.nextWaveWindow)}
                </div>
              )}
              <WaselSelect
                value={sort}
                onChange={(value) => setSort(value as typeof sort)}
                options={[
                  { value: 'price', label: t.cheapest },
                  { value: 'time', label: t.earliest },
                  { value: 'rating', label: t.topRated },
                ]}
                containerStyle={{ width: 150, gap: 0 }}
              />
            </div>

            {/* Results list */}
            <div className="wsl-results-col">
              <AnimatePresence>
                {inventoryLoading ? (
                  <motion.div
                    key="ride-inventory-loading"
                    role="status" aria-live="polite" aria-label={t.searching}
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                    className="wsl-card"
                    style={{ textAlign: 'center', padding: '2rem 1.5rem', color: DS.sub }}
                  >
                    {t.searching}
                  </motion.div>
                ) : results.length === 0 ? (
                  <motion.div
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                    className="wsl-card"
                    style={{ padding: '3.75rem 1.5rem', textAlign: 'center' }}
                  >
                    <div style={{ fontSize: '3rem', marginBottom: '1rem' }} aria-hidden="true">
                      {copy.noResultsIcon}
                    </div>
                    <h3 className="wsl-heading" style={{ marginBottom: '0.5rem' }}>
                      {inventoryError ? copy.inventoryErrorTitle : t.noRidesFound}
                    </h3>
                    <p className="wsl-subtext">
                      {inventoryError ? copy.inventoryErrorDescription : t.noRideYet(selectedSignal?.nextWaveWindow)}
                    </p>
                    <div className="wsl-grid-2" style={{ marginTop: '1.125rem' }}>
                      <WaselButton
                        onClick={() => { setDate(''); setSearched(true); }}
                        variant="outline"
                      >
                        {t.clearDateFilter}
                      </WaselButton>
                      <WaselButton
                        onClick={() => nav(`/app/bus?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)}
                        variant="gold"
                      >
                        {t.openBusFallback}
                      </WaselButton>
                    </div>
                    <WaselButton
                      onClick={() => { void handleDemandCapture(); }}
                      fullWidth variant="outline"
                      style={{ marginTop: '0.625rem' }}
                    >
                      {copy.notifyMe}
                    </WaselButton>
                    {(waitlistMessage || demandStats.active > 0) && (
                      <p className="wsl-subtext" style={{ marginTop: '0.75rem' }}>
                        {waitlistMessage ?? t.activeAlerts(demandStats.active)}
                      </p>
                    )}
                    {nearbyCorridors.length > 0 && (
                      <div style={{ marginTop: '1.25rem', textAlign: ar ? 'right' : 'left' }}>
                        <div className="wsl-heading" style={{ marginBottom: '0.625rem' }}>
                          {t.nearbyCorridors}
                        </div>
                        <div className="wsl-grid-auto">
                          {nearbyCorridors.map(ride => (
                            <WaselButton
                              key={ride.id}
                              onClick={() => { void handleOpenRide(ride); }}
                              variant="outline"
                              style={{ textAlign: 'left', padding: '0.75rem 0.875rem', height: 'auto', justifyContent: 'stretch' }}
                            >
                              <div className="wsl-row-between">
                                <div>
                                  <div style={{ color: 'var(--foreground)', fontWeight: 700, fontSize: '0.84rem' }}>
                                    {ride.from} to {ride.to}
                                  </div>
                                  <div className="wsl-micro">{ride.time} | {ride.driver.name}</div>
                                </div>
                                <span className={`wsl-pill ${ride.seatsAvailable > 0 ? 'wsl-pill-cyan' : 'wsl-pill-gold'}`}>
                                  {ride.seatsAvailable > 0
                                    ? t.formatCurrency(getMovementPriceQuote({
                                        basePriceJod: ride.pricePerSeat,
                                        corridorId: resolveSignalForRoute(ride.from, ride.to)?.id,
                                        forecastDemandScore: resolveSignalForRoute(ride.from, ride.to)?.forecastDemandScore,
                                        membership: routeIntelligence.membership,
                                      }).finalPriceJod)
                                    : t.soldOut}
                                </span>
                              </div>
                            </WaselButton>
                          ))}
                        </div>
                      </div>
                    )}
                  </motion.div>
                ) : (
                  results.map((ride, index) => (
                    <FindRideCard
                      key={ride.id}
                      ride={ride}
                      idx={index}
                      bookingStatus={getRideBookingStatus(ride.id)}
                      signal={resolveSignalForRoute(ride.from, ride.to)}
                      onOpen={() => handleOpenRide(ride)}
                      onOpenBooking={openMyTrips}
                    />
                  ))
                )}
              </AnimatePresence>
            </div>


          </>

        {/* Detail modal */}
        {ctrl.selected && (
          <FindRideTripDetailModal
            ride={ctrl.selected}
            bookingStatus={
              selectedBooking &&
              (selectedBooking.status === 'pending_driver' || selectedBooking.status === 'confirmed')
                ? selectedBooking.status
                : null
            }
            signal={resolveSignalForRoute(ctrl.selected.from, ctrl.selected.to)}
            isBooking={bookingInFlightId === ctrl.selected.id}
            onClose={() => ctrl.setSelected(null)}
            onBook={() => { void handleBook(ctrl.selected!); }}
            onOpenBooking={openMyTrips}
          />
        )}
      </PageShell>
    </Protected>
  );
}

export default FindRidePage;





