/**
 * Start fetching the active language's translation table as early as possible.
 *
 * LanguageProvider renders a full-screen "Loading Wasel…" state until the
 * language JSON (~130-160 KB) resolves, and it only began that fetch from a
 * useEffect, i.e. after the whole app graph had been downloaded, evaluated and
 * mounted. Lighthouse measured the resulting element-render delay at ~2.9 s of
 * the LCP. This module is imported FIRST from main.tsx, so the request goes out
 * in parallel with the rest of the bundle instead of after it.
 *
 * `loadLanguageTranslations` memoises its promise, so LanguageProvider's own
 * call simply joins this one. The language rule mirrors LanguageProvider's
 * initial state: stored 'en' wins, everything else is Arabic.
 */
import { loadLanguageTranslations } from '../locales/tx';

try {
  const stored = localStorage.getItem('wasel-language');
  void loadLanguageTranslations(stored === 'en' ? 'en' : 'ar').catch(() => {
    // LanguageProvider retries and surfaces the error state; nothing to do here.
  });
} catch {
  // Storage can be blocked; LanguageProvider falls back to Arabic and loads it itself.
}
