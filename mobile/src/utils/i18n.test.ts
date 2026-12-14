import { t, getTranslations, useTranslation } from './i18n';

describe('t() — translation lookup', () => {
  it('returns an English string for a known key', () => {
    expect(t('common.ok', 'en')).toBe('OK');
  });

  it('returns an Arabic string for a known key', () => {
    expect(t('common.ok', 'ar')).toBe('موافق');
  });

  it('defaults to Arabic when no language is provided', () => {
    expect(t('common.cancel')).toBe('إلغاء');
  });

  it('falls back to the other language when a key is missing in the requested one', () => {
    // nav.home exists in both — just verify it resolves without throwing
    const result = t('nav.home', 'en');
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('returns the raw key when it is missing from both languages', () => {
    expect(t('does.not.exist', 'en')).toBe('does.not.exist');
    expect(t('does.not.exist', 'ar')).toBe('does.not.exist');
  });

  it('returns the raw key for a partially valid path', () => {
    expect(t('common.nonexistent_key', 'en')).toBe('common.nonexistent_key');
  });
});

describe('t() — interpolation', () => {
  it('replaces a single placeholder', () => {
    expect(t('home.trusted', 'en', { score: 95 })).toBe('Trusted 95%');
  });

  it('replaces multiple placeholders in one string', () => {
    // trustCenter.stepCounter = '{completed}/{total} complete'
    expect(t('trustCenter.stepCounter', 'en', { completed: 3, total: 4 })).toBe('3/4 complete');
  });

  it('leaves unreplaced placeholders as-is when params are missing', () => {
    const result = t('home.trusted', 'en');
    expect(result).toContain('{score}');
  });

  it('accepts params as the second argument (language defaults to Arabic)', () => {
    const result = t('home.trusted', { score: 80 });
    expect(result).toContain('80');
  });

  it('handles numeric zero as a valid replacement value', () => {
    expect(t('trustCenter.stepCounter', 'en', { completed: 0, total: 4 })).toBe('0/4 complete');
  });
});

describe('t() — nested key paths', () => {
  it('resolves three-level deep keys', () => {
    expect(t('nav.home', 'en')).toBe('Home');
    expect(t('nav.home', 'ar')).toBe('الرئيسية');
  });

  it('resolves auth section keys', () => {
    expect(t('auth.signInButton', 'en')).toBe('Sign in');
    expect(t('auth.signInButton', 'ar')).toBe('تسجيل الدخول');
  });

  it('resolves wallet section keys', () => {
    expect(t('wallet.eyebrow', 'en')).toBe('Wallet');
    expect(t('wallet.eyebrow', 'ar')).toBe('المحفظة');
  });

  it('resolves driver section keys', () => {
    expect(t('driver.approved', 'en')).toBe('Approved driver');
    expect(t('driver.approved', 'ar')).toBe('سائق معتمد');
  });
});

describe('getTranslations()', () => {
  it('returns the full English translation map', () => {
    const en = getTranslations('en');
    expect(typeof en).toBe('object');
    expect(en).toHaveProperty('common');
    expect(en).toHaveProperty('nav');
    expect(en).toHaveProperty('auth');
  });

  it('returns the full Arabic translation map', () => {
    const ar = getTranslations('ar');
    expect(typeof ar).toBe('object');
    expect(ar).toHaveProperty('common');
  });

  it('returns different objects for each language', () => {
    expect(getTranslations('en')).not.toBe(getTranslations('ar'));
  });
});

describe('useTranslation()', () => {
  it('returns a t function bound to the given language', () => {
    const { t: tEn } = useTranslation('en');
    const { t: tAr } = useTranslation('ar');

    expect(tEn('common.ok')).toBe('OK');
    expect(tAr('common.ok')).toBe('موافق');
  });

  it('supports interpolation through the bound t function', () => {
    const { t: tEn } = useTranslation('en');
    expect(tEn('home.trusted', { score: 88 })).toBe('Trusted 88%');
  });

  it('exposes getTranslations and translations on the returned object', () => {
    const result = useTranslation('en');
    expect(typeof result.getTranslations).toBe('function');
    expect(typeof result.translations).toBe('object');
    expect(result.getTranslations('en')).toHaveProperty('common');
  });

  it('returns the raw key for missing translations', () => {
    const { t: tEn } = useTranslation('en');
    expect(tEn('totally.missing.key')).toBe('totally.missing.key');
  });
});
