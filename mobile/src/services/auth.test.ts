jest.mock('react-native', () => ({
  Linking: {
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    getInitialURL: jest.fn().mockResolvedValue(null),
    openURL: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../lib/config', () => ({
  waselMobileConfig: {
    hasSupabase: true,
    authRedirectUrl: 'wasel://auth/callback',
  },
  supabase: {
    auth: {
      signInWithPassword: jest.fn(),
      signUp: jest.fn(),
      signInWithOtp: jest.fn(),
      signInWithOAuth: jest.fn(),
      setSession: jest.fn(),
      exchangeCodeForSession: jest.fn(),
      getSession: jest.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: jest.fn().mockReturnValue({ data: { subscription: { unsubscribe: jest.fn() } } }),
      verifyOtp: jest.fn(),
      signOut: jest.fn(),
      refreshSession: jest.fn(),
      updateUser: jest.fn(),
      resetPasswordForEmail: jest.fn(),
    },
    functions: { invoke: jest.fn().mockResolvedValue({ data: null, error: null }) },
  },
}));

jest.mock('./biometricAuth', () => ({
  biometricAuth: {
    initialize: jest.fn().mockResolvedValue(undefined),
    storeSessionForBiometric: jest.fn().mockResolvedValue(undefined),
    clearStoredSession: jest.fn().mockResolvedValue(undefined),
  },
}));

import { Linking } from 'react-native';
import { supabase, waselMobileConfig } from '../lib/config';
import { biometricAuth } from './biometricAuth';
import { mobileAuth } from './auth';

const mockSupabaseAuth = supabase.auth as unknown as {
  signInWithPassword: jest.Mock;
  signUp: jest.Mock;
  signInWithOtp: jest.Mock;
  signInWithOAuth: jest.Mock;
  setSession: jest.Mock;
  exchangeCodeForSession: jest.Mock;
  getSession: jest.Mock;
  onAuthStateChange: jest.Mock;
  verifyOtp: jest.Mock;
  signOut: jest.Mock;
  refreshSession: jest.Mock;
  updateUser: jest.Mock;
  resetPasswordForEmail: jest.Mock;
};

async function flushMicrotasks() {
  await new Promise(resolve => setTimeout(resolve, 0));
}

const fakeSession = (overrides: Record<string, unknown> = {}) => ({
  access_token: 'access-tok',
  refresh_token: 'refresh-tok',
  user: { id: 'user-1', email: 'wasel@example.com' },
  ...overrides,
}) as any;

describe('MobileAuthService', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockSupabaseAuth.getSession.mockResolvedValue({ data: { session: null } });
    (waselMobileConfig as any).hasSupabase = true;
    await flushMicrotasks();
  });

  describe('signInWithEmail', () => {
    it('normalizes the email, signs in, and persists the session for biometrics', async () => {
      mockSupabaseAuth.signInWithPassword.mockResolvedValue({
        data: { session: fakeSession() },
        error: null,
      });

      const result = await mobileAuth.signInWithEmail('  Wasel@Example.com ', 'pw');

      expect(result.error).toBeUndefined();
      expect(mockSupabaseAuth.signInWithPassword).toHaveBeenCalledWith({
        email: 'wasel@example.com',
        password: 'pw',
      });
      expect(biometricAuth.storeSessionForBiometric).toHaveBeenCalledWith('access-tok', 'refresh-tok');
      expect(mobileAuth.isAuthenticated()).toBe(true);
      expect(mobileAuth.getAccessToken()).toBe('access-tok');
    });

    it('returns the supabase error without updating state', async () => {
      mockSupabaseAuth.signInWithPassword.mockResolvedValue({
        data: { session: null },
        error: { message: 'Invalid credentials' },
      });

      const result = await mobileAuth.signInWithEmail('a@b.com', 'wrong');

      expect(result.error).toEqual({ message: 'Invalid credentials' });
      expect(biometricAuth.storeSessionForBiometric).not.toHaveBeenCalled();
    });

    it('returns a friendly error when no session comes back despite no error', async () => {
      mockSupabaseAuth.signInWithPassword.mockResolvedValue({ data: { session: null }, error: null });

      const result = await mobileAuth.signInWithEmail('a@b.com', 'pw');

      expect(result.error?.message).toBe('Sign in did not return a session.');
    });

    it('catches a thrown exception and returns it as an error', async () => {
      mockSupabaseAuth.signInWithPassword.mockRejectedValue(new Error('network down'));

      const result = await mobileAuth.signInWithEmail('a@b.com', 'pw');

      expect(result.error?.message).toBe('network down');
    });
  });

  describe('signIn', () => {
    it('resolves with the signed-in user on success', async () => {
      mockSupabaseAuth.signInWithPassword.mockResolvedValue({
        data: { session: fakeSession({ user: { id: 'user-2' } }) },
        error: null,
      });

      const result = await mobileAuth.signIn('a@b.com', 'pw');

      expect(result.user).toEqual({ id: 'user-2' });
      expect(result.error).toBeUndefined();
    });

    it('resolves with a null user and the error on failure', async () => {
      mockSupabaseAuth.signInWithPassword.mockResolvedValue({
        data: { session: null },
        error: { message: 'nope' },
      });

      const result = await mobileAuth.signIn('a@b.com', 'pw');

      expect(result.user).toBeNull();
      expect(result.error).toEqual({ message: 'nope' });
    });
  });

  describe('signUpWithEmail', () => {
    it('refuses to sign up when Supabase auth is not configured', async () => {
      (waselMobileConfig as any).hasSupabase = false;

      const result = await mobileAuth.signUpWithEmail('a@b.com', 'pw');

      expect(result.error?.message).toBe('Supabase auth is not configured.');
      expect(mockSupabaseAuth.signUp).not.toHaveBeenCalled();
    });

    it('normalizes the email and forwards metadata plus the redirect URL', async () => {
      mockSupabaseAuth.signUp.mockResolvedValue({ data: { session: null, user: { identities: [{ identity_id: 'identity-1' }] } }, error: null });

      const result = await mobileAuth.signUpWithEmail('  A@B.com ', 'pw', { referralCode: 'X1' });

      expect(result.error).toBeUndefined();
      expect(result.requiresEmailConfirmation).toBe(true);
      expect(mockSupabaseAuth.signUp).toHaveBeenCalledWith({
        email: 'a@b.com',
        password: 'pw',
        options: {
          emailRedirectTo: 'wasel://auth/callback',
          data: { referralCode: 'X1' },
        },
      });
    });

    it('passes through a supabase error', async () => {
      mockSupabaseAuth.signUp.mockResolvedValue({ error: { message: 'Email taken' } });

      const result = await mobileAuth.signUpWithEmail('a@b.com', 'pw');

      expect(result.error).toEqual({ message: 'Email taken' });
    });
  });

  describe('signInWithPhone', () => {
    it('returns a friendly error (does not throw) for an unparsable phone number', async () => {
      const result = await mobileAuth.signInWithPhone('123');

      expect(result.error?.message).toBe('Please enter a valid phone number.');
      expect(mockSupabaseAuth.signInWithOtp).not.toHaveBeenCalled();
    });

    it('normalizes a valid Jordanian number to E.164 and requests an OTP', async () => {
      mockSupabaseAuth.signInWithOtp.mockResolvedValue({ error: null });

      const result = await mobileAuth.signInWithPhone('0791234567');

      expect(result.error).toBeUndefined();
      expect(mockSupabaseAuth.signInWithOtp).toHaveBeenCalledWith({ phone: '+962791234567' });
    });

    it('passes through a supabase error for a valid number', async () => {
      mockSupabaseAuth.signInWithOtp.mockResolvedValue({ error: { message: 'Rate limited' } });

      const result = await mobileAuth.signInWithPhone('0791234567');

      expect(result.error).toEqual({ message: 'Rate limited' });
    });
  });

  describe('verifyOtp', () => {
    it('verifies against the same normalized number the OTP was sent to', async () => {
      mockSupabaseAuth.verifyOtp.mockResolvedValue({ error: null });

      const result = await mobileAuth.verifyOtp('+962 79 123 4567', '123456');

      expect(result.error).toBeUndefined();
      expect(mockSupabaseAuth.verifyOtp).toHaveBeenCalledWith({
        phone: '+962791234567',
        token: '123456',
        type: 'sms',
      });
    });

    it('returns a friendly error without calling Supabase for an invalid number', async () => {
      const result = await mobileAuth.verifyOtp('123', '123456');

      expect(result.error?.message).toBe('Please enter a valid phone number.');
      expect(mockSupabaseAuth.verifyOtp).not.toHaveBeenCalled();
    });

    it('passes through a supabase error', async () => {
      mockSupabaseAuth.verifyOtp.mockResolvedValue({ error: { message: 'Token has expired' } });

      const result = await mobileAuth.verifyOtp('0791234567', '000000');

      expect(result.error).toEqual({ message: 'Token has expired' });
    });
  });

  describe('password recovery callback', () => {
    it('opens the password recovery state after exchanging a recovery code', async () => {
      mockSupabaseAuth.exchangeCodeForSession.mockResolvedValue({
        data: { session: fakeSession() },
        error: null,
      });

      const handled = await mobileAuth.completeAuthFromUrl(
        'wasel://auth/callback?code=recovery-code&type=recovery',
      );

      expect(handled).toBe(true);
      expect(mobileAuth.getState().passwordRecovery).toBe(true);
      expect(mockSupabaseAuth.exchangeCodeForSession).toHaveBeenCalledWith('recovery-code');
    });
  });

  describe('signInWithOAuth (via signInWithGoogle)', () => {
    it('refuses when Supabase auth is not configured', async () => {
      (waselMobileConfig as any).hasSupabase = false;

      const result = await mobileAuth.signInWithGoogle();

      expect(result.error?.message).toBe('Supabase auth is not configured.');
      expect(mockSupabaseAuth.signInWithOAuth).not.toHaveBeenCalled();
    });

    it('opens the returned OAuth URL on success', async () => {
      mockSupabaseAuth.signInWithOAuth.mockResolvedValue({ data: { url: 'https://oauth.example/authorize' }, error: null });

      const result = await mobileAuth.signInWithGoogle();

      expect(result.error).toBeUndefined();
      expect(mockSupabaseAuth.signInWithOAuth).toHaveBeenCalledWith({
        provider: 'google',
        options: { redirectTo: 'wasel://auth/callback', skipBrowserRedirect: true },
      });
      expect(Linking.openURL).toHaveBeenCalledWith('https://oauth.example/authorize');
    });

    it('errors when no OAuth URL comes back', async () => {
      mockSupabaseAuth.signInWithOAuth.mockResolvedValue({ data: { url: null }, error: null });

      const result = await mobileAuth.signInWithGoogle();

      expect(result.error?.message).toBe('No google OAuth URL was returned.');
      expect(Linking.openURL).not.toHaveBeenCalled();
    });

    it('passes through a supabase error', async () => {
      mockSupabaseAuth.signInWithOAuth.mockResolvedValue({ data: null, error: { message: 'denied' } });

      const result = await mobileAuth.signInWithGoogle();

      expect(result.error).toEqual({ message: 'denied' });
    });
  });

  describe('completeAuthFromUrl', () => {
    it('throws a friendly message for an access_denied callback', async () => {
      await expect(
        mobileAuth.completeAuthFromUrl('wasel://auth/callback?error=access_denied'),
      ).rejects.toThrow('You have denied access');
    });

    it('throws a friendly message for a server_error callback', async () => {
      await expect(
        mobileAuth.completeAuthFromUrl('wasel://auth/callback?error=server_error'),
      ).rejects.toThrow('authentication provider is currently unavailable');
    });

    it('throws the raw error_description for any other error code', async () => {
      await expect(
        mobileAuth.completeAuthFromUrl(
          'wasel://auth/callback?error=invalid_request&error_description=Something%20odd',
        ),
      ).rejects.toThrow('Something odd');
    });

    it('ignores implicit tokens and returns false without a PKCE code', async () => {
      const result = await mobileAuth.completeAuthFromUrl(
        'wasel://auth/callback#access_token=abc&refresh_token=def',
      );
      expect(result).toBe(false);
      expect(mockSupabaseAuth.exchangeCodeForSession).not.toHaveBeenCalled();
    });

    it('exchanges the PKCE code and persists the resulting session for biometrics', async () => {
      mockSupabaseAuth.exchangeCodeForSession.mockResolvedValue({
        data: { session: fakeSession() },
        error: null,
      });

      const result = await mobileAuth.completeAuthFromUrl(
        'wasel://auth/callback?code=one-time-code',
      );

      expect(result).toBe(true);
      expect(mockSupabaseAuth.exchangeCodeForSession).toHaveBeenCalledWith('one-time-code');
      expect(biometricAuth.storeSessionForBiometric).toHaveBeenCalledWith('access-tok', 'refresh-tok');
      expect(mobileAuth.isAuthenticated()).toBe(true);
    });

    it('throws when the PKCE code exchange returns an error', async () => {
      mockSupabaseAuth.exchangeCodeForSession.mockResolvedValue({
        data: { session: null },
        error: new Error('bad token'),
      });

      await expect(
        mobileAuth.completeAuthFromUrl('wasel://auth/callback?code=invalid-code'),
      ).rejects.toThrow('bad token');
    });
  });

  describe('restoreSession', () => {
    it('returns true on a successful setSession call', async () => {
      mockSupabaseAuth.setSession.mockResolvedValue({ error: null });

      const result = await mobileAuth.restoreSession({ accessToken: 'a', refreshToken: 'r' });

      expect(result).toBe(true);
      expect(mockSupabaseAuth.setSession).toHaveBeenCalledWith({ access_token: 'a', refresh_token: 'r' });
    });

    it('returns false when setSession errors', async () => {
      mockSupabaseAuth.setSession.mockResolvedValue({ error: new Error('expired') });

      const result = await mobileAuth.restoreSession({ accessToken: 'a', refreshToken: 'r' });

      expect(result).toBe(false);
    });
  });

  describe('subscribe', () => {
    it('calls a new subscriber immediately, and again after a state change', async () => {
      mockSupabaseAuth.signInWithPassword.mockResolvedValue({
        data: { session: fakeSession() },
        error: null,
      });

      const cb = jest.fn();
      const unsubscribe = mobileAuth.subscribe(cb);
      expect(cb).toHaveBeenCalledTimes(1);

      await mobileAuth.signInWithEmail('a@b.com', 'pw');
      expect(cb.mock.calls.length).toBeGreaterThanOrEqual(2);

      cb.mockClear();
      unsubscribe();
      await mobileAuth.signInWithEmail('a@b.com', 'pw');
      expect(cb).not.toHaveBeenCalled();
    });
  });
});


describe('MobileAuthService remaining lifecycle methods', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabaseAuth.getSession.mockResolvedValue({ data: { session: null } });
  });

  it('exposes the current session and user through its read-only accessors', async () => {
    mockSupabaseAuth.signInWithPassword.mockResolvedValue({
      data: { session: fakeSession() }, error: null,
    });
    await mobileAuth.signInWithEmail('user@example.com', 'pw');

    await expect(mobileAuth.getSession()).resolves.toEqual(fakeSession());
    expect(mobileAuth.getUser()).toEqual(fakeSession().user);
    expect(mobileAuth.getCurrentUser()).toEqual(fakeSession().user);
    expect(mobileAuth.getAccessToken()).toBe('access-tok');
    expect(mobileAuth.getState().loading).toBe(false);
  });

  it('returns a refreshed Supabase session', async () => {
    const session = fakeSession({ access_token: 'refreshed-token' });
    mockSupabaseAuth.refreshSession.mockResolvedValue({ data: { session }, error: null });

    await expect(mobileAuth.refreshSession()).resolves.toEqual(session);
    expect(mockSupabaseAuth.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('signs out locally and clears the biometric session', async () => {
    mockSupabaseAuth.signOut.mockResolvedValue({ error: null });

    await expect(mobileAuth.signOut()).resolves.toBeUndefined();
    expect(mockSupabaseAuth.signOut).toHaveBeenCalledWith();
    expect(biometricAuth.clearStoredSession).toHaveBeenCalledTimes(1);
  });

  it('signs out all devices and clears biometrics after server success', async () => {
    mockSupabaseAuth.signOut.mockResolvedValue({ error: null });

    await expect(mobileAuth.signOutAllDevices()).resolves.toBeUndefined();
    expect(mockSupabaseAuth.signOut).toHaveBeenCalledWith({ scope: 'global' });
    expect(biometricAuth.clearStoredSession).toHaveBeenCalledTimes(1);
  });

  it('does not clear local biometrics when global sign-out fails', async () => {
    mockSupabaseAuth.signOut.mockResolvedValue({ error: new Error('network failure') });

    await expect(mobileAuth.signOutAllDevices()).rejects.toThrow('network failure');
    expect(biometricAuth.clearStoredSession).not.toHaveBeenCalled();
  });

  it('updates email, metadata, and password through Supabase Auth', async () => {
    mockSupabaseAuth.updateUser.mockResolvedValue({ error: null });

    await expect(mobileAuth.updateEmail('new@example.com')).resolves.toEqual({});
    await expect(mobileAuth.updateUser({ display_name: 'Laith' })).resolves.toEqual({});
    await expect(mobileAuth.changePassword('new-password')).resolves.toEqual({});

    expect(mockSupabaseAuth.updateUser).toHaveBeenNthCalledWith(1, { email: 'new@example.com' });
    expect(mockSupabaseAuth.updateUser).toHaveBeenNthCalledWith(2, { data: { display_name: 'Laith' } });
    expect(mockSupabaseAuth.updateUser).toHaveBeenNthCalledWith(3, { password: 'new-password' });
  });

  it('returns Supabase errors from profile and password updates', async () => {
    mockSupabaseAuth.updateUser.mockResolvedValue({ error: { message: 'policy denied' } });

    await expect(mobileAuth.updateEmail('new@example.com')).resolves.toEqual({
      error: { message: 'policy denied' },
    });
    await expect(mobileAuth.updateUser({ display_name: 'Test' })).resolves.toEqual({
      error: { message: 'policy denied' },
    });
    await expect(mobileAuth.changePassword('pw')).resolves.toEqual({
      error: { message: 'policy denied' },
    });
  });

  it('normalizes the email and uses the configured redirect for password recovery', async () => {
    mockSupabaseAuth.resetPasswordForEmail.mockResolvedValue({ error: null });

    await expect(mobileAuth.resetPassword('  USER@EXAMPLE.COM ')).resolves.toEqual({});
    expect(mockSupabaseAuth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', {
      redirectTo: 'wasel://auth/callback',
    });
  });

  it('returns a password recovery error without swallowing it', async () => {
    mockSupabaseAuth.resetPasswordForEmail.mockResolvedValue({ error: { message: 'email unavailable' } });

    await expect(mobileAuth.resetPassword('user@example.com')).resolves.toEqual({
      error: { message: 'email unavailable' },
    });
  });

  it('initializes listeners and restores the stored session when no deep link is present', async () => {
    const session = fakeSession({ access_token: 'restored-token' });
    (Linking.getInitialURL as jest.Mock).mockResolvedValue(null);
    mockSupabaseAuth.getSession.mockResolvedValue({ data: { session } });

    await mobileAuth.initialize();

    expect(Linking.addEventListener).toHaveBeenCalledWith('url', expect.any(Function));
    expect(mockSupabaseAuth.onAuthStateChange).toHaveBeenCalledWith(expect.any(Function));
    expect(mobileAuth.getAccessToken()).toBe('restored-token');
    expect(mobileAuth.getState().loading).toBe(false);
  });
});
