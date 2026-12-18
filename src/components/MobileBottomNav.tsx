/**
 * Minimal customer navigation: Rides, Packages, and Buses.
 * Secondary actions and account activity remain in their contextual flows.
 */
import { Bus, Package, Search } from 'lucide-react';
import { useLocation } from 'react-router';
import { CORE_NAV_ITEMS } from '../config/user-navigation';
import { useLanguage } from '../contexts/LanguageContext';
import { toAppHref, useIframeSafeNavigate, type SafeNavigate } from '../hooks/useIframeSafeNavigate';
import { handleSpaLinkClick } from '../utils/linkNavigation';
import { C, F, Z } from '../utils/wasel-ds';

const ICONS = {
  find: Search,
  packages: Package,
  bus: Bus,
} as const;

interface MobileBottomNavProps {
  language?: 'en' | 'ar';
}

function NavItem({ item, isActive, isArabic, navigate }: {
  item: typeof CORE_NAV_ITEMS[number];
  isActive: boolean;
  isArabic: boolean;
  navigate: SafeNavigate;
}) {
  const Icon = ICONS[item.id];
  const accent = item.accent === 'gold' ? C.gold : C.cyan;

  return (
    <a
      href={toAppHref(item.path)}
      onClick={event => handleSpaLinkClick(event, () => { void navigate(item.path); })}
      aria-label={isArabic ? item.labelAr : item.label}
      aria-current={isActive ? 'page' : undefined}
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        minHeight: 56,
        minWidth: 64,
        padding: '7px 8px 6px',
        border: 0,
        borderRadius: 12,
        background: isActive ? 'rgba(88,221,255,0.08)' : 'transparent',
        color: isActive ? accent : 'var(--muted-foreground)',
        cursor: 'pointer',
        textDecoration: 'none',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <Icon size={20} strokeWidth={isActive ? 2.2 : 1.8} aria-hidden="true" />
      <span style={{
        fontSize: '0.75rem',
        fontWeight: isActive ? 700 : 500,
        color: 'inherit',
        fontFamily: F,
        lineHeight: 1.25,
        whiteSpace: 'nowrap',
      }}>
        {isArabic ? item.labelAr : item.label}
      </span>
    </a>
  );
}

export function MobileBottomNav({ language }: MobileBottomNavProps) {
  const { language: activeLanguage } = useLanguage();
  const location = useLocation();
  const navigate = useIframeSafeNavigate();
  const isArabic = (language ?? activeLanguage) === 'ar';

  const isActive = (path: string) => {
    const pathname = location.pathname.startsWith('/app/')
      ? location.pathname.slice(4)
      : location.pathname;
    return pathname === path || pathname.startsWith(`${path}/`);
  };

  return (
    <nav
      className="wasel-bottom-nav"
      aria-label={isArabic ? 'التنقل الرئيسي' : 'Main navigation'}
      style={{
        position: 'fixed',
        insetInline: 0,
        bottom: 0,
        zIndex: Z.sticky,
        display: 'flex',
        flexDirection: 'row',
        justifyContent: 'space-around',
        alignItems: 'stretch',
        gap: 8,
        padding: '6px 12px max(8px, env(safe-area-inset-bottom, 8px))',
        background: 'rgba(8,29,57,0.97)',
        borderTop: '1px solid var(--border)',
        boxShadow: '0 -8px 24px rgba(8,29,57,0.24)',
      }}
    >
      {CORE_NAV_ITEMS.map(item => (
        <NavItem
          key={item.id}
          item={item}
          isActive={isActive(item.path)}
          isArabic={isArabic}
          navigate={navigate}
        />
      ))}
      <style>{`
        .wasel-bottom-nav { display: flex; }
        .wasel-bottom-nav a:focus-visible {
          outline: 2px solid var(--wasel-focus, #58DDFF);
          outline-offset: -2px;
        }
        @media (min-width: 900px) {
          .wasel-bottom-nav { display: none !important; }
        }
      `}</style>
    </nav>
  );
}
