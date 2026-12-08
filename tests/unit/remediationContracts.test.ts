import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8');

describe('Remediation contract guarantees across Backend, Web, and Mobile', () => {
  const edgeIndex = read('supabase/functions/make-server-0b1f4071/index.ts');
  const vehiclesHandler = read('supabase/functions/make-server-0b1f4071/_handlers/vehicles.ts');
  const busHandler = read('supabase/functions/make-server-0b1f4071/_handlers/bus.ts');
  const schedSafetyHandler = read('supabase/functions/make-server-0b1f4071/_handlers/schedulingAndSafety.ts');
  const tripsHandler = read('supabase/functions/make-server-0b1f4071/_handlers/trips.ts');
  const packagesHandler = read('supabase/functions/make-server-0b1f4071/_handlers/packages.ts');
  const walletHandler = read('supabase/functions/make-server-0b1f4071/_handlers/wallet.ts');
  const packageWalletMigration = read('supabase/migrations/20261208113305_package_wallet_escrow_functions.sql');
  const walletSchemaMigration = read('supabase/migrations/20261208115325_reconcile_wallet_topups_and_package_ledger.sql');
  const walletReadMigration = read('supabase/migrations/20261208120126_allow_authenticated_wallet_reads.sql');
  const walletShared = read('supabase/functions/make-server-0b1f4071/_handlers/shared.ts');

  it('registers all newly added canonical routes in the edge router', () => {
    for (const id of [
      'vehicles',
      'drivers-get',
      'bus',
      'scheduled-pickups',
      'safety-contacts',
      'safety-sos',
      'ride-live-alias',
    ]) {
      expect(edgeIndex).toContain(`id: '${id}'`);
    }
    expect(vehiclesHandler).toContain('handleVehicleRequest');
    expect(vehiclesHandler).toContain('handleGetDriverProfile');
    expect(busHandler).toContain('handleBusRequest');
    expect(schedSafetyHandler).toContain('handleScheduledPickupsRequest');
    expect(schedSafetyHandler).toContain('handleSafetyContactsRequest');
    expect(schedSafetyHandler).toContain('handleSosDispatch');
  });

  it('uses canonical trips/bookings/packages columns without legacy drift', () => {
    expect(tripsHandler).toContain(".select( 'id, driver_id, origin, destination, departure_date");
    expect(tripsHandler).toContain(".eq( 'id', tripRoute.id )");
    expect(tripsHandler).not.toContain(".select( 'trip_id, driver_id, trip_status' )");
    expect(tripsHandler).toContain(".eq( 'passenger_id', auth.canonicalUser.id )");
    expect(packagesHandler).toContain('body.weight ?? body.weightKg');
    expect(packagesHandler).toContain("'/packages/carrier/'");
    expect(walletHandler).toContain(".eq( 'package_id', referenceId )");
  });

  it('keeps package wallet debit, refund, and payout atomic and server-only', () => {
    for (const functionName of [
      'app_pay_with_wallet',
      'app_refund_package_escrow',
      'app_confirm_package_delivery',
    ]) {
      expect(packageWalletMigration).toContain(`security definer`);
      expect(packageWalletMigration).toContain(`revoke all on function public.${functionName}`);
      expect(packageWalletMigration).toContain(`to service_role`);
    }
    expect(packageWalletMigration).toContain("set search_path = pg_catalog, public");
    expect(packageWalletMigration).toContain("'idempotency_key'");
    expect(packageWalletMigration).toContain("'Insufficient wallet balance'");
    expect(packageWalletMigration).toContain("unique (package_id, reference_type)");
    expect(walletHandler).toContain("referenceType !== 'package_delivery'");
    expect(walletHandler).toContain(".select( 'balance, currency, is_active' )");
    expect(walletHandler).not.toContain(".update( { escrow_status: 'escrowed' } )");
    const mobilePackages = read('mobile/src/screens/PackagesScreen.tsx');
    expect(mobilePackages).toContain("payment.data?.success !== true");
    expect(mobilePackages).toContain('لا تسلّم الطرد قبل تأكيد الدفع');
    expect(walletSchemaMigration).toContain('app_finalize_wallet_top_up');
    expect(walletSchemaMigration).toContain("'amount_unverified'");
    expect(walletSchemaMigration).toContain('record_package_wallet_ledger');
    expect(walletSchemaMigration).toContain("'package_payment', 'package_earning'");
    expect(walletReadMigration).toContain('wallets_owner_read');
    expect(walletReadMigration).toContain('to authenticated');
    expect(walletReadMigration).toContain('using (user_id = (select auth.uid()))');
    expect(walletReadMigration).not.toContain('grant insert');
    expect(walletShared).toContain(".from( 'payments' )");
    expect(walletShared).toContain(".from( 'wallet_transactions' )");
  });

  it('normalizes Web and Mobile wallet top-ups strictly to stripe or cliq', () => {
    const webWalletApi = read('src/services/wallet/walletApi.ts');
    const webWalletCtrl = read('src/features/wallet/useWalletDashboardController.ts');
    const mobilePayments = read('mobile/src/services/payments.ts');

    expect(webWalletApi).toContain("const normalizedMethod = paymentMethod === 'cliq' ? 'cliq' : 'stripe'");
    expect(webWalletCtrl).toContain("useState('stripe')");
    expect(mobilePayments).toContain("const normalizedMethod = paymentMethod === 'cliq' ? 'cliq' : 'stripe'");
    expect(mobilePayments).not.toContain("paymentMethod: 'card'");
  });

  it('eliminates critical Mobile defects in Auth, Profile, Vehicle, Rides, Map, and Bus', () => {
    const security = read('mobile/src/screens/SecuritySettingsScreen.tsx');
    const profile = read('mobile/src/screens/ProfileScreen.tsx');
    const vehicleForm = read('mobile/src/screens/VehicleFormScreen.tsx');
    const advSearch = read('mobile/src/screens/AdvancedSearchScreen.tsx');
    const scheduled = read('mobile/src/screens/ScheduledRideScreen.tsx');
    const liveTracking = read('mobile/src/screens/LiveTrackingScreen.tsx');
    const busScreen = read('mobile/src/screens/BusScreen.tsx');
    const offline = read('mobile/src/services/offline.ts');

    expect(security).not.toContain('new-password-123');
    expect(security).not.toContain('Alert.prompt');
    expect(security).toContain('gdpr/deletions');
    expect(security).toContain('gdpr/exports');

    expect(profile).not.toContain("'/profile/me'");
    expect(profile).not.toContain("'/trips?limit=100'");

    expect(vehicleForm).not.toContain('DriverScreen');
    expect(vehicleForm).not.toContain('placeholder="pending|approved|rejected"');

    expect(advSearch).toContain('trips/search');
    expect(advSearch).not.toContain('rides/search');
    expect(advSearch).toContain('onPress={onBook}');

    expect(scheduled).toContain("'scheduled-pickups'");
    expect(liveTracking).toContain('live-trip?tripId=');
    expect(busScreen).not.toContain("type: 'PACKAGE_REQUEST'");
    expect(offline).toContain('scheduled-pickups');
    expect(offline).toContain('bus/bookings');
  });
});
