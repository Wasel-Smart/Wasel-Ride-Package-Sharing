import { beforeAll, describe, expect, it } from 'vitest';
import * as chunks from '@/locales';
import { loadLanguageTranslations, resolve, setCurrentLang, tx } from '@/locales/tx';
import type { Language } from '@/locales/translations';

/**
 * Regression guard for the flat-table collision bug.
 *
 * Every locale chunk is merged into ONE flat table per language, so two chunks that define the
 * same key used to overwrite each other and `tx('chunk.key')` returned whichever chunk was
 * merged last (the cookie banner dialog was announced as "Dispute Resolution", English
 * screens showed Arabic labels, and `description` resolved to the cookie text everywhere).
 *
 * The translation table now carries a chunk-scoped overlay for every shadowed key; these
 * tests prove each `chunk.key` resolves to that chunk's own text.
 *
 * The language JSON is generated from translations.ts by `npm run test:unit`
 * (scripts/generate-locale-assets.mjs), so run the suite through that script.
 */

type ChunkPair = { en: Record<string, unknown>; ar: Record<string, unknown> };

const LANGUAGES: Language[] = ['en', 'ar'];

function isChunkPair(value: unknown): value is ChunkPair {
  if (typeof value !== 'object' || value === null) {return false;}
  const candidate = value as Record<string, unknown>;
  return typeof candidate.en === 'object' && candidate.en !== null
    && typeof candidate.ar === 'object' && candidate.ar !== null;
}

describe('locale chunk scoping', () => {
  beforeAll(async () => {
    await Promise.all(LANGUAGES.map(language => loadLanguageTranslations(language)));
  });

  it('resolves the cookie banner title to its own chunk, not a colliding key', () => {
    setCurrentLang('en');
    expect(tx('cookieConsentBanner.cookie_consent')).toBe('Cookie Consent');
    expect(resolve('cookieConsentBanner.cookie_consent', 'ar')).toBe('موافقة الكوكيز');
  });

  it('resolves cookie banner copy through its own namespace', () => {
    expect(resolve('cookieConsentBanner.reject_all', 'en')).toBe('Reject all');
    expect(resolve('cookieConsentBanner.accept_all', 'en')).toBe('Accept all');
    expect(resolve('cookieConsentBanner.description', 'en')).toMatch(/^We use cookies to keep you signed in/);
  });

  it.each(LANGUAGES)('every string in every chunk resolves to that chunk\'s own value (%s)', language => {
    const mismatches: string[] = [];

    for (const [name, chunk] of Object.entries(chunks)) {
      if (!isChunkPair(chunk)) {continue;}
      const own = chunk[language] as Record<string, unknown>;
      const other = chunk[language === 'en' ? 'ar' : 'en'] as Record<string, unknown>;

      for (const [key, value] of Object.entries(own)) {
        // Dotted keys and nested nodes take the legacy path; only plain strings that exist in
        // BOTH languages are overlaid (that is what keeps en/ar key sets identical).
        if (typeof value !== 'string' || key.includes('.') || typeof other[key] !== 'string') {continue;}

        const resolved = resolve(`${name}.${key}`, language);
        if (resolved !== value) {
          mismatches.push(`${name}.${key}: expected ${JSON.stringify(value)}, got ${JSON.stringify(resolved)}`);
        }
      }
    }

    expect(mismatches.slice(0, 20)).toEqual([]);
  });
});
