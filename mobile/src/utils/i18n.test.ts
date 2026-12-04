import { t, getTranslations } from './i18n';

describe('i18n', () => {
  it('returns English strings by default', () => {
    expect(t('profile.title', 'en')).toBe('My Account');
  });

  it('returns Arabic strings when requested', () => {
    expect(t('profile.title', 'ar')).toBe('حسابي');
  });

  it('falls back to key when translation missing', () => {
    expect(t('missing.deep.key', 'en')).toBe('missing.deep.key');
  });

  it('replaces placeholders', () => {
    expect(t('trustCenter.remainingChecksHelp', 'en', { remaining: '3' })).toBe('Complete 3 remaining checks and avoid any stuck state.');
  });

  it('returns Arabic placeholder replacement', () => {
    expect(t('trustCenter.remainingChecksHelp', 'ar', { remaining: '٣' })).toBe('أكمل ٣ خطوات متبقية وتجنب أي حالة معلقة.');
  });

  it('getTranslations returns full dictionary', () => {
    const en = getTranslations('en') as Record<string, unknown>;
    expect((en.profile as Record<string, string>).title).toBe('My Account');
    const ar = getTranslations('ar') as Record<string, unknown>;
    expect((ar.profile as Record<string, string>).title).toBe('حسابي');
  });
});

describe('dashboard translations', () => {
  // Keys referenced directly by JordanNetworkMap, MoreScreen, the tab bar and HomeScreen.
  const requiredKeys = [
    'dashboard.jordanNetwork',
    'dashboard.legendRides',
    'dashboard.legendPackages',
    'dashboard.legendBuses',
    'dashboard.cityAmman',
    'dashboard.cityIrbid',
    'dashboard.cityJerash',
    'dashboard.cityMafraq',
    'dashboard.cityZarqa',
    'dashboard.cityAqaba',
    'dashboard.zoomIn',
    'dashboard.zoomOut',
    'dashboard.recenter',
    'dashboard.moreTitle',
    'dashboard.moreSubtitle',
    'dashboard.viewCorridor',
    'dashboard.systemOnline',
    'nav.dashboard',
    'nav.findRide',
    'nav.offerRide',
    'nav.more',
  ];

  it.each(requiredKeys)('%s exists in English and Arabic', key => {
    expect(t(key, 'en')).not.toBe(key);
    expect(t(key, 'ar')).not.toBe(key);
  });

  it('English and Arabic dashboard namespaces define the same keys', () => {
    const en = Object.keys((getTranslations('en') as Record<string, Record<string, string>>).dashboard ?? {}).sort();
    const ar = Object.keys((getTranslations('ar') as Record<string, Record<string, string>>).dashboard ?? {}).sort();
    expect(en.length).toBeGreaterThan(0);
    expect(ar).toEqual(en);
  });

  it('interpolates counts in Arabic and English', () => {
    expect(t('dashboard.corridorsCount', 'en', { count: 2 })).toBe('2 corridors');
    expect(t('dashboard.corridorsCount', 'ar', { count: 2 })).toContain('2');
  });
});
