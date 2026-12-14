import { device, element, by, expect, waitFor } from 'detox';

// testIDs match SignInScreen: signin-email, signin-password, signin-submit
// Tab bar IDs: rides-tab, more-tab, more-screen, more-row-safety, more-row-wallet
// Screen root IDs: home-screen, ride-request-screen, safety-screen, wallet-screen

async function signIn() {
  await waitFor(element(by.id('signin-email'))).toBeVisible().withTimeout(8000);
  await element(by.id('signin-email')).typeText('test@example.com');
  await element(by.id('signin-password')).typeText('password123');
  await element(by.id('signin-submit')).tap();
  await waitFor(element(by.id('home-screen'))).toBeVisible().withTimeout(10000);
}

describe('Wasel Ride Flow', () => {
  beforeAll(async () => {
    await device.launchApp({
      permissions: { location: 'always', notifications: 'YES', camera: 'YES' },
      newInstance: true,
    });
  });

  beforeEach(async () => {
    await device.reloadReactNative();
  });

  it('logs in and reaches home screen', async () => {
    await signIn();
  });

  it('opens ride request via the Rides tab', async () => {
    await signIn();
    await element(by.id('rides-tab')).tap();
    await waitFor(element(by.id('ride-request-screen'))).toBeVisible().withTimeout(5000);
    await expect(element(by.id('origin-input'))).toBeVisible();
    await expect(element(by.id('destination-input'))).toBeVisible();
    await expect(element(by.id('seats-input'))).toBeVisible();
  });

  it('navigates to safety center and validates SOS button', async () => {
    await signIn();
    await element(by.id('more-tab')).tap();
    await waitFor(element(by.id('more-screen'))).toBeVisible().withTimeout(5000);
    await element(by.id('more-row-safety')).tap();
    await waitFor(element(by.id('safety-screen'))).toBeVisible().withTimeout(5000);
    await expect(element(by.id('sos-button'))).toBeVisible();
  });

  it('opens wallet and validates balance surface', async () => {
    await signIn();
    await element(by.id('more-tab')).tap();
    await waitFor(element(by.id('more-screen'))).toBeVisible().withTimeout(5000);
    await element(by.id('more-row-wallet')).tap();
    await waitFor(element(by.id('wallet-screen'))).toBeVisible().withTimeout(5000);
    await expect(element(by.id('wallet-topup-button'))).toBeVisible();
  });
});
