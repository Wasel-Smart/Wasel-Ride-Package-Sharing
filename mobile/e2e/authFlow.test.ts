import { device, element, by, expect, waitFor } from 'detox';

// testIDs are taken directly from the screen implementations:
//   SignInScreen:        signin-email, signin-password, signin-submit, signin-signup, signin-forgot
//   SignUpScreen:        signup-firstName, signup-lastName, signup-email, signup-phone, signup-password, signup-submit
//   ForgotPasswordScreen: forgot-password-screen, forgot-email, forgot-reset-button
//   PhoneAuthScreen:    phoneauth-phone, phoneauth-send, phoneauth-back
// There is no root testID on SignInScreen's SafeAreaView; the first assertion
// checks a visible element instead.

describe('Wasel Auth Flow', () => {
  beforeAll(async () => {
    await device.launchApp({
      permissions: { location: 'always', notifications: 'YES', camera: 'YES' },
      newInstance: true,
    });
    // Fresh installs land on onboarding first; skip it.
    try {
      await waitFor(element(by.id('onboarding-skip'))).toBeVisible().withTimeout(4000);
      await element(by.id('onboarding-skip')).tap();
    } catch {
      // Already onboarded — nothing to skip.
    }
  });

  beforeEach(async () => {
    await device.reloadReactNative();
  });

  it('renders email-first sign-in screen', async () => {
    await waitFor(element(by.id('signin-email'))).toBeVisible().withTimeout(8000);
    await expect(element(by.id('signin-email'))).toBeVisible();
    await expect(element(by.id('signin-password'))).toBeVisible();
    await expect(element(by.id('signin-submit'))).toBeVisible();
    await expect(element(by.id('signin-phone'))).not.toExist();
    await expect(element(by.id('signin-signup'))).toBeVisible();
    await expect(element(by.id('signin-forgot'))).toBeVisible();
  });

  it('navigates to sign-up and validates fields', async () => {
    await waitFor(element(by.id('signin-signup'))).toBeVisible().withTimeout(8000);
    await element(by.id('signin-signup')).tap();
    await waitFor(element(by.id('signup-firstName'))).toBeVisible().withTimeout(5000);
    await expect(element(by.id('signup-firstName'))).toBeVisible();
    await expect(element(by.id('signup-lastName'))).toBeVisible();
  });

  it('navigates to forgot password and validates fields', async () => {
    await waitFor(element(by.id('signin-forgot'))).toBeVisible().withTimeout(8000);
    await element(by.id('signin-forgot')).tap();
    await waitFor(element(by.id('forgot-password-screen'))).toBeVisible().withTimeout(5000);
    await expect(element(by.id('forgot-email'))).toBeVisible();
    await expect(element(by.id('forgot-reset-button'))).toBeVisible();
  });

});
