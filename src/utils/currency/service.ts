import type { SupportedCurrency, CurrencyConfig, Money } from './types';
import { PLATFORM_CURRENCY, CURRENCIES, EXCHANGE_RATES_FROM_JOD, SUPPORTED_CURRENCY_CODES } from './data';
import { getCurrentLang } from '../../locales/tx';

/** Create a Money object with explicit currency. */
export function money(amount: number, currency: SupportedCurrency = PLATFORM_CURRENCY): Money {
  return { amount, currency };
}

// ─── Currency service ─────────────────────────────────────────────────────────

const STORAGE_KEY = import.meta.env.VITE_CURRENCY_STORAGE_KEY || 'wasel-preferred-currency';
const LOCALE_CURRENCY_PREFIXES = [
  [ 'ar-ae', 'AED' ],
  [ 'ar-sa', 'SAR' ],
  [ 'ar-eg', 'EGP' ],
  [ 'ar-kw', 'KWD' ],
  [ 'ar-bh', 'BHD' ],
  [ 'ar-qa', 'QAR' ],
  [ 'ar-om', 'OMR' ],
  [ 'ar-ma', 'MAD' ],
  [ 'ar-tn', 'TND' ],
  [ 'ar-iq', 'IQD' ],
  [ 'ar-jo', 'JOD' ],
  [ 'en-gb', 'GBP' ],
  [ 'de', 'EUR' ],
  [ 'fr', 'EUR' ],
  [ 'ar', 'JOD' ],
  // Generic English (en, en-US) intentionally falls through to PLATFORM_CURRENCY (JOD):
  // Wasel prices and charges in JOD, and many Jordanians use English-language browsers.
  // Anyone who wants another display currency can pick it; the choice is persisted.
] as const satisfies readonly ( readonly [ string, SupportedCurrency ] )[];

export class CurrencyService {
  private static _instance: CurrencyService | null = null;
  private _current: SupportedCurrency;

  private constructor() {
    this._current = this._detectPreference();
  }

  static getInstance(): CurrencyService {
    if (!CurrencyService._instance) {
      CurrencyService._instance = new CurrencyService();
    }
    return CurrencyService._instance;
  }

  static getCurrencyConfig(code: SupportedCurrency): CurrencyConfig {
    return CURRENCIES[code];
  }

  static formatAmount(amount: number, currency: SupportedCurrency = PLATFORM_CURRENCY): string {
    return CurrencyService.getInstance().format(amount, currency);
  }

  // ── Preference detection ──────────────────────────────────────────────────

  private _detectPreference(): SupportedCurrency {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && (SUPPORTED_CURRENCY_CODES as readonly string[]).includes(saved)) {
        return saved as SupportedCurrency;
      }
    } catch {
      // localStorage unavailable (SSR / private mode)
    }

    const lang = typeof navigator === 'undefined' ? 'ar-jo' : navigator.language.toLowerCase();
    return LOCALE_CURRENCY_PREFIXES.find( ( [ prefix ] ) => lang.startsWith( prefix ) )?.[ 1 ] ?? PLATFORM_CURRENCY;
  }

  // ── Getters / setters ─────────────────────────────────────────────────────

  get current(): SupportedCurrency {
    return this._current;
  }
  get config(): CurrencyConfig {
    return CURRENCIES[this._current];
  }
  get minFare(): number {
    return CURRENCIES[this._current].minFare;
  }

  setCurrency(code: SupportedCurrency): void {
    this._current = code;
    try {
      localStorage.setItem(STORAGE_KEY, code);
    } catch {
      /* noop */
    }
  }

  // ── Conversion ────────────────────────────────────────────────────────────

  /**
   * Convert a JOD amount to the display currency.
   * All backend amounts are stored in JOD.
   */
  fromJOD(jodAmount: number, to: SupportedCurrency = this._current): number {
    if (to === 'JOD') {return jodAmount;}
    const rate = EXCHANGE_RATES_FROM_JOD[to];
    return Math.round(jodAmount * rate * 1_000) / 1_000;
  }

  /**
   * Convert a display-currency amount back to JOD for storage / API calls.
   */
  toJOD(amount: number, from: SupportedCurrency = this._current): number {
    if (from === 'JOD') {return amount;}
    const rate = EXCHANGE_RATES_FROM_JOD[from];
    return Math.round((amount / rate) * 1_000) / 1_000;
  }

  /**
   * Convert between any two supported currencies via JOD as the pivot.
   */
  convert(amount: number, from: SupportedCurrency, to: SupportedCurrency): number {
    if (from === to) {return amount;}
    const inJOD = this.toJOD(amount, from);
    return this.fromJOD(inJOD, to);
  }

  // ── Formatting ────────────────────────────────────────────────────────────

  /**
   * Format an amount in the given (or current) currency using Intl.NumberFormat.
   * @example format(3.5, 'JOD') → "3.500 د.أ"
   */
  format(amount: number, currency?: SupportedCurrency): string {
    const curr = currency ?? this._current;
    const config = CURRENCIES[curr];
    // Arabic-locale currencies (ar-JO etc.) render Arabic-Indic digits and an Arabic
    // currency mark. Keep that for the Arabic UI, but use Latin digits when the
    // interface is English so prices don't switch script mid-page.
    const locale = getCurrentLang() === 'en' && config.locale.startsWith('ar')
      ? 'en-US'
      : config.locale;
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: config.code,
        minimumFractionDigits: config.decimals,
        maximumFractionDigits: config.decimals,
      }).format(amount);
    } catch {
      // Fallback if Intl doesn't recognise the currency (rare)
      return `${amount.toFixed(config.decimals)} ${config.symbol}`;
    }
  }

  /**
   * Short format: symbol + amount, no Intl (useful for compact UI).
   * @example formatShort(3.5, 'JOD') → "د.أ 3.500"
   */
  formatShort(amount: number, currency?: SupportedCurrency): string {
    const curr = currency ?? this._current;
    const config = CURRENCIES[curr];
    return `${config.symbol} ${amount.toFixed(config.decimals)}`;
  }

  /**
   * Format a JOD amount for display in the user's preferred currency.
   * Convenience wrapper for fromJOD + format.
   */
  formatFromJOD(jodAmount: number): string {
    const displayAmount = this.fromJOD(jodAmount);
    return this.format(displayAmount);
  }

  getSymbol(currency?: SupportedCurrency): string {
    return CURRENCIES[currency ?? this._current].symbol;
  }

  getAvailable(): CurrencyConfig[] {
    return SUPPORTED_CURRENCY_CODES.map(c => CURRENCIES[c]);
  }
}

