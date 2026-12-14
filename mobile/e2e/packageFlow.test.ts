import { device, element, by, expect, waitFor } from 'detox';

// testIDs match the real screens:
//   SignInScreen:   signin-email, signin-password, signin-submit
//   PackagesScreen: packages-screen, package-pickup-input, package-dropoff-input,
//                   package-weight-input, submit-package-button, package-request-result

async function signIn() {
  await waitFor(element(by.id('signin-email'))).toBeVisible().withTimeout(8000);
  await element(by.id('signin-email')).typeText('test@example.com');
  await element(by.id('signin-password')).typeText('password123');
  await element(by.id('signin-submit')).tap();
  await waitFor(element(by.id('home-screen'))).toBeVisible().withTimeout(10000);
}

describe('Wasel Package Flow', () => {
  beforeAll(async () => {
    await device.launchApp({
      permissions: { location: 'always', notifications: 'YES', camera: 'YES' },
      newInstance: true,
    });
  });

  beforeEach(async () => {
    await device.reloadReactNative();
  });

  it('logs in and opens packages tab', async () => {
    await signIn();
    await element(by.id('packages-tab')).tap();
    await waitFor(element(by.id('packages-screen'))).toBeVisible().withTimeout(5000);
    await expect(element(by.id('package-pickup-input'))).toBeVisible();
    await expect(element(by.id('package-dropoff-input'))).toBeVisible();
    await expect(element(by.id('package-weight-input'))).toBeVisible();
  });

  it('fills the package form and submits', async () => {
    await signIn();
    await element(by.id('packages-tab')).tap();
    await waitFor(element(by.id('packages-screen'))).toBeVisible().withTimeout(5000);

    await element(by.id('package-pickup-input')).clearText();
    await element(by.id('package-pickup-input')).typeText('عمّان');
    await element(by.id('package-dropoff-input')).clearText();
    await element(by.id('package-dropoff-input')).typeText('إربد');
    await element(by.id('package-weight-input')).clearText();
    await element(by.id('package-weight-input')).typeText('2');

    await element(by.id('submit-package-button')).tap();
    await waitFor(element(by.id('package-request-result'))).toBeVisible().withTimeout(5000);
  });
});
