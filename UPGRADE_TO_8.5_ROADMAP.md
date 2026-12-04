# Wasel: 7.8 → 8.5+ Upgrade Roadmap

**Current Score**: 7.8/10  
**Target Score**: 8.5+  
**Effort**: ~3-4 weeks (2 engineers)  
**Risk**: Medium (touches auth + money)

---

## Strategy

Fix the **3 critical gaps** that block 8.5+:

1. **Missing RLS policies** (security gap)
2. **Unverified payment flows** (money risk)
3. **Shallow test coverage** (confidence gap)

Each fix raises 1-2 dimensions by 1-1.5 points. Combined effect: **7.8 → 8.6**.

---

## Phase 1: Row-Level Security (Week 1) — **+0.7 to Security**

**Current**: Edge functions authenticate manually. No Postgres policies. Service-role key bypasses all checks.  
**Target**: Every table has RLS. Even service-role cannot cross user boundaries.

### Tasks

#### 1.1 Add RLS Policies

Create `supabase/migrations/20261205000000_add_rls_policies.sql`:

```sql
-- Enable RLS on all user-facing tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;

-- Users: own profile only
CREATE POLICY "users_select_own" ON public.users
  FOR SELECT
  USING (auth.uid() = auth_user_id OR id = auth.uid());

CREATE POLICY "users_update_own" ON public.users
  FOR UPDATE
  USING (auth.uid() = auth_user_id OR id = auth.uid());

-- Drivers: read all (for search), write own only
CREATE POLICY "drivers_select_all" ON public.drivers
  FOR SELECT
  USING (true);

CREATE POLICY "drivers_update_own" ON public.drivers
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = drivers.user_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );

-- Trips: read open trips, write own trips
CREATE POLICY "trips_select_open" ON public.trips
  FOR SELECT
  USING (
    trip_status IN ('open', 'booked', 'in_progress')
    OR EXISTS (
      SELECT 1 FROM public.drivers
      JOIN public.users ON users.id = drivers.user_id
      WHERE drivers.driver_id = trips.driver_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );

CREATE POLICY "trips_insert_own" ON public.trips
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.drivers
      JOIN public.users ON users.id = drivers.user_id
      WHERE drivers.driver_id = trips.driver_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );

CREATE POLICY "trips_update_own" ON public.trips
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.drivers
      JOIN public.users ON users.id = drivers.user_id
      WHERE drivers.driver_id = trips.driver_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );

-- Bookings: passengers read own, drivers read their trip bookings
CREATE POLICY "bookings_select_own" ON public.bookings
  FOR SELECT
  USING (
    -- Passenger sees their bookings
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = bookings.passenger_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
    OR
    -- Driver sees bookings for their trips
    EXISTS (
      SELECT 1 FROM public.trips
      JOIN public.drivers ON drivers.driver_id = trips.driver_id
      JOIN public.users ON users.id = drivers.user_id
      WHERE trips.trip_id = bookings.trip_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );

CREATE POLICY "bookings_insert_own" ON public.bookings
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = bookings.passenger_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );

CREATE POLICY "bookings_update_own_or_driver" ON public.bookings
  FOR UPDATE
  USING (
    -- Passenger can cancel
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = bookings.passenger_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
    OR
    -- Driver can confirm/reject
    EXISTS (
      SELECT 1 FROM public.trips
      JOIN public.drivers ON drivers.driver_id = trips.driver_id
      JOIN public.users ON users.id = drivers.user_id
      WHERE trips.trip_id = bookings.trip_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );

-- Packages: sender reads own, carrier reads assigned packages
CREATE POLICY "packages_select_own" ON public.packages
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = packages.sender_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
    OR
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = packages.carrier_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );

CREATE POLICY "packages_insert_own" ON public.packages
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = packages.sender_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );

-- Wallet: own transactions only
CREATE POLICY "wallet_select_own" ON public.wallet_transactions
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = wallet_transactions.user_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );

-- Payment events: own events only (read-only for users)
CREATE POLICY "payment_events_select_own" ON public.payment_events
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE users.id = payment_events.user_id
        AND (users.auth_user_id = auth.uid() OR users.id = auth.uid())
    )
  );
```

#### 1.2 Service Role Bypass Policy

Edge functions need service-role to write on behalf of users. Add bypass role:

```sql
-- Allow service role to bypass RLS when acting as system
CREATE POLICY "service_role_bypass" ON public.users
  FOR ALL
  USING (current_setting('request.jwt.claims', true)::json->>'role' = 'service_role')
  WITH CHECK (current_setting('request.jwt.claims', true)::json->>'role' = 'service_role');

-- Repeat for other tables (drivers, trips, bookings, packages, wallet_transactions, payment_events)
```

#### 1.3 Test RLS

Create `tests/database/rls-policies.test.ts`:

```typescript
import { createClient } from '@supabase/supabase-js';
import { describe, it, expect, beforeAll } from 'vitest';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL!;
const ANON_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY!;

describe('RLS Policies', () => {
  let userAClient: ReturnType<typeof createClient>;
  let userBClient: ReturnType<typeof createClient>;
  
  beforeAll(async () => {
    // Create two test users, sign them in, get their clients
    // (Actual implementation depends on your test setup)
  });

  it('User A cannot read User B profile', async () => {
    const { data, error } = await userAClient
      .from('users')
      .select('*')
      .eq('id', 'user-b-id');
    
    expect(data).toHaveLength(0);
  });

  it('User A cannot update User B trip', async () => {
    const { error } = await userAClient
      .from('trips')
      .update({ price_per_seat: 999 })
      .eq('trip_id', 'user-b-trip-id');
    
    expect(error).toBeTruthy();
  });

  it('Passenger cannot see other passenger bookings', async () => {
    const { data } = await userAClient
      .from('bookings')
      .select('*')
      .eq('passenger_id', 'user-b-id');
    
    expect(data).toHaveLength(0);
  });
});
```

**Deliverable**: RLS on all tables. Service-role bypass for workers. 15+ RLS tests passing.

**Impact**: Security **7.8 → 8.5** (plugs the biggest hole)

---

## Phase 2: Payment Integration Tests (Week 2) — **+1.0 to Payments**

**Current**: Stripe wrapper exists but no test proves it works. Wallet E2E mocks backend.  
**Target**: Live Stripe test mode integration. Prove capture, refund, payout.

### Tasks

#### 2.1 Stripe Test Mode Setup

Add to `.env.test`:

```bash
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PUBLISHABLE_KEY=pk_test_...
VITE_STRIPE_PUBLISHABLE_KEY=pk_test_...
```

#### 2.2 Stripe Integration Test

Create `tests/integration/stripe-payments.test.ts`:

```typescript
import Stripe from 'stripe';
import { describe, it, expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2024-11-20.acacia' });
const supabase = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

describe('Stripe Payment Flow', () => {
  it('creates payment intent and captures', async () => {
    // 1. Create payment intent
    const intent = await stripe.paymentIntents.create({
      amount: 1500, // 15 JOD
      currency: 'jod',
      payment_method: 'pm_card_visa', // Test card
      confirm: true,
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
    });

    expect(intent.status).toBe('succeeded');

    // 2. Record in wallet_transactions
    const { data, error } = await supabase.from('wallet_transactions').insert({
      user_id: 'test-user-id',
      amount: 15.0,
      transaction_type: 'top_up',
      status: 'completed',
      stripe_payment_intent_id: intent.id,
    }).select().single();

    expect(error).toBeNull();
    expect(data.amount).toBe(15.0);
  });

  it('issues refund', async () => {
    // Create a charge first
    const intent = await stripe.paymentIntents.create({
      amount: 1000,
      currency: 'jod',
      payment_method: 'pm_card_visa',
      confirm: true,
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
    });

    // Refund it
    const refund = await stripe.refunds.create({
      payment_intent: intent.id,
      amount: 1000,
    });

    expect(refund.status).toBe('succeeded');
  });

  it('records payout to driver', async () => {
    // Simulate driver earning from completed trip
    const { data } = await supabase.from('wallet_transactions').insert({
      user_id: 'driver-user-id',
      amount: 20.0,
      transaction_type: 'ride_earning',
      status: 'completed',
      metadata: { trip_id: 'trip-123' },
    }).select().single();

    expect(data.amount).toBe(20.0);
  });
});
```

#### 2.3 Wallet Top-Up E2E (Real Backend)

Update `e2e/wallet.spec.ts` to hit real Stripe test mode:

```typescript
test('top-up writes to wallet_transactions', async ({ page }) => {
  await seedDemoSession(page);
  await page.goto(`${BASE}/app/wallet`);

  const beforeBalance = await page.locator('[data-testid="wallet-balance"]').textContent();

  await page.getByRole('button', { name: /add money/i }).click();
  await page.getByPlaceholder('0.00').fill('15');
  await page.getByRole('button', { name: /top up 15 jod/i }).click();

  // Wait for Stripe redirect or success message
  await expect(page.getByText(/top-up successful/i)).toBeVisible({ timeout: 10000 });

  // Verify balance increased
  const afterBalance = await page.locator('[data-testid="wallet-balance"]').textContent();
  expect(parseFloat(afterBalance!) - parseFloat(beforeBalance!)).toBeCloseTo(15, 1);
});
```

#### 2.4 Package Escrow Release

Wire the missing payout trigger. Add to `supabase/functions/package-service/index.ts`:

```typescript
async function releaseEscrowOnDelivery(packageId: string) {
  const { data: pkg } = await admin
    .from('packages')
    .select('carrier_id, delivery_fee, escrow_released')
    .eq('package_id', packageId)
    .single();

  if (!pkg || pkg.escrow_released) return;

  // Credit carrier's wallet
  await admin.from('wallet_transactions').insert({
    user_id: pkg.carrier_id,
    amount: pkg.delivery_fee,
    transaction_type: 'package_delivery_earning',
    status: 'completed',
    metadata: { package_id: packageId },
  });

  // Mark escrow released
  await admin
    .from('packages')
    .update({ escrow_released: true, escrow_released_at: new Date().toISOString() })
    .eq('package_id', packageId);
}

// Call on delivery confirmation:
if (body.action === 'verify-delivery') {
  // ... existing verification logic ...
  await releaseEscrowOnDelivery(packageId);
}
```

**Test**:

```typescript
it('releases escrow on delivery', async () => {
  const pkg = await createTestPackage({ delivery_fee: 5.0, carrier_id: 'driver-123' });

  await verifyDelivery(pkg.package_id, 'correct-code');

  const { data: updated } = await supabase
    .from('packages')
    .select('escrow_released, escrow_released_at')
    .eq('package_id', pkg.package_id)
    .single();

  expect(updated.escrow_released).toBe(true);

  const { data: txn } = await supabase
    .from('wallet_transactions')
    .select('*')
    .eq('user_id', 'driver-123')
    .eq('transaction_type', 'package_delivery_earning')
    .single();

  expect(txn.amount).toBe(5.0);
});
```

**Deliverable**: 8+ Stripe integration tests. Wallet E2E hits real test-mode backend. Escrow release wired + tested.

**Impact**: Payments **6.5 → 7.5**, Packages **7.5 → 8.0**, Wallet **7.2 → 8.0**

---

## Phase 3: Raise Coverage Gates (Week 3) — **+0.5 to Testing**

**Current**: 35/40/45/42 branch/fn/line/stmt  
**Target**: 50/55/60/55 (midpoint toward 75/80/85/85)

### Strategy

Focus on **money+auth paths first** (highest risk):

1. `src/features/wallet/*` → 70% coverage
2. `src/services/core/fetch-client.ts` → 80%
3. `src/platform/rbac.ts` (via `@wasel/rbac`) → 90%
4. `src/domain/rides/lifecycle.ts` → 85%
5. `src/utils/sanitization.ts` → 75%

### Tasks

#### 3.1 Wallet Tests

Create `src/features/wallet/__tests__/walletRuntime.test.ts`:

```typescript
import { resolveWalletRuntimeMode } from '../walletRuntime';
import { describe, it, expect } from 'vitest';

describe('walletRuntime', () => {
  it('redirects when no user', () => {
    expect(resolveWalletRuntimeMode({ hasUser: false, backendReady: true })).toBe('redirect');
  });

  it('shows unavailable when backend down', () => {
    expect(resolveWalletRuntimeMode({ hasUser: true, backendReady: false })).toBe('unavailable');
  });

  it('goes live when user and backend ready', () => {
    expect(resolveWalletRuntimeMode({ hasUser: true, backendReady: true })).toBe('live');
  });
});
```

Create `src/features/wallet/__tests__/WalletDashboard.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { WalletDashboard } from '../WalletDashboard';
import { describe, it, expect } from 'vitest';

describe('WalletDashboard', () => {
  it('renders balance', () => {
    render(<WalletDashboard balance={25.5} transactions={[]} />);
    expect(screen.getByText(/25.5/)).toBeInTheDocument();
  });

  it('shows empty state when no transactions', () => {
    render(<WalletDashboard balance={0} transactions={[]} />);
    expect(screen.getByText(/no transactions/i)).toBeInTheDocument();
  });
});
```

#### 3.2 Circuit Breaker Tests

Create `src/utils/__tests__/circuitBreaker.test.ts`:

```typescript
import { CircuitBreaker, CircuitState } from '../circuitBreaker';
import { describe, it, expect, vi } from 'vitest';

describe('CircuitBreaker', () => {
  it('opens after threshold failures', async () => {
    const breaker = new CircuitBreaker('test', { failureThreshold: 3, timeout: 100 });
    const failFn = vi.fn().mockRejectedValue(new Error('fail'));

    for (let i = 0; i < 3; i++) {
      await breaker.execute(failFn).catch(() => {});
    }

    expect(breaker.getState()).toBe(CircuitState.OPEN);
  });

  it('half-opens after timeout', async () => {
    const breaker = new CircuitBreaker('test', { failureThreshold: 2, timeout: 50 });
    const fn = vi.fn().mockRejectedValue(new Error('fail'));

    await breaker.execute(fn).catch(() => {});
    await breaker.execute(fn).catch(() => {});
    expect(breaker.getState()).toBe(CircuitState.OPEN);

    await new Promise(r => setTimeout(r, 60));
    await breaker.execute(fn).catch(() => {});
    expect(breaker.getState()).toBe(CircuitState.HALF_OPEN);
  });
});
```

#### 3.3 RBAC Tests

Create `packages/rbac/src/__tests__/rbac.test.ts`:

```typescript
import { hasPermission, resolveAccessRole, getRolesWithPermission } from '../index';
import { describe, it, expect } from 'vitest';

describe('RBAC', () => {
  it('admin has all permissions', () => {
    expect(hasPermission('admin', 'payments:write')).toBe(true);
    expect(hasPermission('admin', 'users:impersonate')).toBe(true);
  });

  it('user cannot write payments', () => {
    expect(hasPermission('user', 'payments:write')).toBe(false);
  });

  it('finance can write payments but not impersonate', () => {
    expect(hasPermission('finance', 'payments:write')).toBe(true);
    expect(hasPermission('finance', 'users:impersonate')).toBe(false);
  });

  it('resolves unknown role to guest', () => {
    expect(resolveAccessRole('hacker')).toBe('guest');
    expect(resolveAccessRole(null)).toBe('guest');
  });

  it('payment:write held by admin and finance only', () => {
    const roles = getRolesWithPermission('payments:write');
    expect(roles).toContain('admin');
    expect(roles).toContain('finance');
    expect(roles).not.toContain('user');
  });
});
```

#### 3.4 Update Coverage Gates

Edit `vitest.config.ts`:

```typescript
thresholds: {
  branches: 50,   // was 35
  functions: 55,  // was 40
  lines: 60,      // was 45
  statements: 55, // was 42
}
```

Run `npm run verify:coverage` — expect it to **fail** initially. Add tests until it passes.

**Deliverable**: 40+ new unit tests. Coverage 50/55/60/55. All gates pass.

**Impact**: Testing **6.0 → 7.0** (still below target 75/80/85/85 but significant progress)

---

## Phase 4: Critical Flow E2E Tests (Week 4) — **+0.5 to Testing, +0.3 Overall**

Add end-to-end tests for the **three money flows**:

### 4.1 Complete Ride Flow

`e2e/complete-ride-flow.spec.ts`:

```typescript
test('passenger books ride, driver completes, driver gets paid', async ({ page }) => {
  // 1. Driver posts ride
  await signInAsDriver(page);
  await postRide({ from: 'Amman', to: 'Aqaba', seats: 3, price: 20 });

  // 2. Passenger books
  await signInAsPassenger(page);
  await page.goto(`${BASE}/app/find-ride`);
  await searchRide('Amman', 'Aqaba');
  await bookRide({ seats: 2 });

  // 3. Driver accepts
  await signInAsDriver(page);
  await page.goto(`${BASE}/app/my-trips`);
  await acceptBooking();

  // 4. Trip completes
  await completeTrip();

  // 5. Verify driver balance increased
  await page.goto(`${BASE}/app/wallet`);
  const balance = await page.locator('[data-testid="wallet-balance"]').textContent();
  expect(parseFloat(balance!)).toBeGreaterThan(0);
});
```

### 4.2 Package Delivery Flow

`e2e/package-delivery-flow.spec.ts`:

```typescript
test('sender creates package, carrier delivers, carrier gets paid', async ({ page }) => {
  await signInAsSender(page);
  await createPackage({ from: 'Amman', to: 'Zarqa', weight: 2 });

  const pickupCode = await getPickupCode();

  await signInAsCarrier(page);
  await page.goto(`${BASE}/app/packages`);
  await verifyPickup(pickupCode);

  await simulateDelivery();
  const deliveryCode = await getDeliveryCode();
  await verifyDelivery(deliveryCode);

  // Verify escrow released
  await page.goto(`${BASE}/app/wallet`);
  await expect(page.getByText(/package delivery earning/i)).toBeVisible();
});
```

### 4.3 Wallet Top-Up Flow

`e2e/wallet-topup-flow.spec.ts`:

```typescript
test('user tops up wallet via Stripe', async ({ page }) => {
  await seedDemoSession(page);
  const before = await getWalletBalance(page);

  await page.goto(`${BASE}/app/wallet`);
  await page.getByRole('button', { name: /add money/i }).click();
  await page.getByPlaceholder('0.00').fill('50');
  await page.getByRole('button', { name: /top up/i }).click();

  // Fill Stripe test card
  await fillStripeCard(page, '4242424242424242', '12/34', '123');
  await page.getByRole('button', { name: /pay/i }).click();

  await expect(page.getByText(/success/i)).toBeVisible({ timeout: 15000 });

  const after = await getWalletBalance(page);
  expect(after - before).toBeCloseTo(50, 1);
});
```

**Deliverable**: 3 critical flow E2E tests passing.

**Impact**: Testing **7.0 → 7.5**, Overall confidence **+0.3**

---

## Expected Outcome

| Dimension | Before | After | Delta |
|---|---|---|---|
| Security | 7.8 | **8.5** | +0.7 |
| Payments | 6.5 | **7.5** | +1.0 |
| Packages | 7.5 | **8.0** | +0.5 |
| Wallet | 7.2 | **8.0** | +0.8 |
| Testing | 6.0 | **7.5** | +1.5 |
| **Overall** | **7.8** | **8.6** | **+0.8** |

---

## Implementation Order

```
Week 1: RLS policies + tests         → Security 8.5
Week 2: Stripe integration + escrow  → Payments/Wallet 7.5/8.0
Week 3: Coverage 50/55/60/55         → Testing 7.0
Week 4: Critical flow E2E            → Testing 7.5
```

---

## Risk Mitigation

1. **RLS breaks existing flows**: Test on staging first. Service-role bypass must work for workers.
2. **Stripe test mode flaky**: Use idempotency keys. Retry on 500/503.
3. **Coverage gates block CI**: Raise incrementally (40→45→50), not all at once.
4. **Escrow release race**: Use DB transaction + idempotency check (`escrow_released` flag).

---

## Success Criteria

- [ ] RLS enabled on 7 tables
- [ ] 15+ RLS policy tests passing
- [ ] 8+ Stripe integration tests passing
- [ ] Package escrow release wired + tested
- [ ] Coverage gates 50/55/60/55
- [ ] 3 critical flow E2E tests passing
- [ ] No production incidents from changes
- [ ] **Overall score 8.5+**

---

## Next Steps (Beyond 8.5)

To reach **9.0+**:

- Coverage 75/80/85/85 (target from README)
- Detox mobile E2E suite (currently empty)
- Load testing with k6 (smoke/soak/production)
- Live trace showing Sentry capturing errors
- Commission payout to Wasel's ledger (noted gap)
- RLS audit by external security firm

---

**Start**: Phase 1 (RLS) — biggest security gap, highest impact.
