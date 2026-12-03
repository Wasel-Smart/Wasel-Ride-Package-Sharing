import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getAuthCallbackUrl,
  getSmsSupportUrl,
  getSupportEmailUrl,
  getSupportPhoneUrl,
  getWhatsAppSupportUrl,
  normalizeReturnToPath,
  resolveAuthRedirectOrigin,
} from '../../src/utils/env/helpers';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('normalizeReturnToPath', () => {
  it('uses the default route for missing values', () => {
    expect(normalizeReturnToPath(undefined)).toBe('/app/find-ride');
    expect(normalizeReturnToPath(null)).toBe('/app/find-ride');
    expect(normalizeReturnToPath('')).toBe('/app/find-ride');
  });

  it('accepts an internal absolute path', () => {
    expect(normalizeReturnToPath('/app/bookings?tab=upcoming')).toBe('/app/bookings?tab=upcoming');
  });

  it('rejects protocol-relative and external paths', () => {
    expect(normalizeReturnToPath('//evil.example/path')).toBe('/app/find-ride');
    expect(normalizeReturnToPath('https://evil.example')).toBe('/app/find-ride');
    expect(normalizeReturnToPath('javascript:alert(1)')).toBe('/app/find-ride');
  });

  it('supports a caller-supplied safe fallback', () => {
    expect(normalizeReturnToPath('//evil.example', '/app/home')).toBe('/app/home');
  });
});

describe('getAuthCallbackUrl', () => {
  it('builds the callback URL and includes valid string parameters', () => {
    vi.stubEnv('VITE_AUTH_CALLBACK_PATH', '/app/auth/callback');
    const result = new URL(getAuthCallbackUrl('https://wasel14.online/', {
      code: 'one-time-code',
      returnTo: '/app/bookings',
      empty: '',
      missing: undefined,
    }));

    expect(result.origin).toBe('https://wasel14.online');
    expect(result.pathname).toBe('/app/auth/callback');
    expect(result.searchParams.get('code')).toBe('one-time-code');
    expect(result.searchParams.get('returnTo')).toBe('/app/bookings');
    expect(result.searchParams.has('empty')).toBe(false);
    expect(result.searchParams.has('missing')).toBe(false);
  });

  it('normalizes an unsafe return path before placing it in the callback URL', () => {
    const result = new URL(getAuthCallbackUrl('https://wasel14.online', {
      returnTo: '//attacker.example',
    }));
    expect(result.searchParams.get('returnTo')).toBe('/app/find-ride');
  });

  it('uses the configured callback path and app URL when no origin is supplied', () => {
    vi.stubEnv('VITE_APP_URL', 'https://wasel14.online');
    vi.stubEnv('VITE_AUTH_CALLBACK_PATH', 'auth/finish');
    const result = new URL(getAuthCallbackUrl());
    expect(result.pathname).toBe('/auth/finish');
  });
});

describe('resolveAuthRedirectOrigin', () => {
  it('keeps the current HTTP origin during local development', () => {
    expect(resolveAuthRedirectOrigin()).toBe(window.location.origin);
  });

  it('keeps the current host when it matches the configured host', () => {
    vi.stubEnv('VITE_APP_URL', 'https://wasel14.online');
    vi.stubGlobal('window', { location: { origin: 'https://wasel14.online', host: 'wasel14.online', hostname: 'wasel14.online' } });
    expect(resolveAuthRedirectOrigin()).toBe('https://wasel14.online');
  });

  it('keeps the www/apex host variant to preserve the PKCE cookie host', () => {
    vi.stubEnv('VITE_APP_URL', 'https://wasel14.online');
    vi.stubGlobal('window', { location: { origin: 'https://www.wasel14.online', host: 'www.wasel14.online', hostname: 'www.wasel14.online' } });
    expect(resolveAuthRedirectOrigin()).toBe('https://www.wasel14.online');
  });

  it('uses the configured origin when the current HTTPS host is unrelated', () => {
    vi.stubEnv('VITE_APP_URL', 'https://wasel14.online');
    vi.stubGlobal('window', { location: { origin: 'https://untrusted.example', host: 'untrusted.example', hostname: 'untrusted.example' } });
    expect(resolveAuthRedirectOrigin()).toBe('https://wasel14.online');
  });

  it('uses the configured URL during server-side rendering', () => {
    vi.stubEnv('VITE_APP_URL', 'https://wasel14.online');
    vi.stubGlobal('window', undefined);
    expect(resolveAuthRedirectOrigin()).toBe('https://wasel14.online');
  });
});

describe('support contact URL helpers', () => {
  it('builds a WhatsApp link with a normalized number and encoded message', () => {
    vi.stubEnv('VITE_SUPPORT_WHATSAPP_NUMBER', '+962 79 123 4567');
    vi.stubEnv('VITE_ENABLE_WHATSAPP_NOTIFICATIONS', 'true');
    expect(getWhatsAppSupportUrl('I need help now')).toBe('https://wa.me/962791234567?text=I%20need%20help%20now');
  });

  it('returns an empty WhatsApp link when disabled or unconfigured', () => {
    vi.stubEnv('VITE_SUPPORT_WHATSAPP_NUMBER', '+962791234567');
    vi.stubEnv('VITE_ENABLE_WHATSAPP_NOTIFICATIONS', 'false');
    expect(getWhatsAppSupportUrl()).toBe('');
  });

  it('builds an email link with encoded subject and body', () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', 'help@wasel.jo');
    vi.stubEnv('VITE_ENABLE_EMAIL_NOTIFICATIONS', 'true');
    const result = getSupportEmailUrl('Ride issue', 'Please call me');
    expect(result).toContain('mailto:help@wasel.jo?');
    expect(result).toContain('subject=Ride+issue');
    expect(result).toContain('body=Please+call+me');
  });

  it('omits empty email parameters and returns empty when email notifications are disabled', () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', 'help@wasel.jo');
    vi.stubEnv('VITE_ENABLE_EMAIL_NOTIFICATIONS', 'true');
    expect(getSupportEmailUrl('', '')).toBe('mailto:help@wasel.jo');
    vi.stubEnv('VITE_ENABLE_EMAIL_NOTIFICATIONS', 'false');
    expect(getSupportEmailUrl()).toBe('');
  });

  it('builds an SMS link and supports an empty message', () => {
    vi.stubEnv('VITE_SUPPORT_SMS_NUMBER', '+962791234567');
    vi.stubEnv('VITE_ENABLE_SMS_NOTIFICATIONS', 'true');
    expect(getSmsSupportUrl('Hello Wasel')).toBe('sms:+962791234567?body=Hello%20Wasel');
    expect(getSmsSupportUrl('')).toBe('sms:+962791234567');
  });

  it('returns an empty SMS link when disabled or unconfigured', () => {
    vi.stubEnv('VITE_SUPPORT_SMS_NUMBER', '+962791234567');
    vi.stubEnv('VITE_ENABLE_SMS_NOTIFICATIONS', 'false');
    expect(getSmsSupportUrl()).toBe('');
  });

  it('builds a telephone link when a support number is configured', () => {
    vi.stubEnv('VITE_SUPPORT_PHONE_NUMBER', '+962 6 555 1234');
    expect(getSupportPhoneUrl()).toBe('tel:+96265551234');
  });

  it('returns an empty telephone link when no number is configured', () => {
    vi.stubEnv('VITE_SUPPORT_PHONE_NUMBER', '');
    expect(getSupportPhoneUrl()).toBe('');
  });
});
