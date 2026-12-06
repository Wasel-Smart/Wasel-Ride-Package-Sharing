import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Activity, Settings, ShieldCheck, Sparkles, UserCircle2, Wallet, X } from 'lucide-react';
import { WaselLogo } from '../../components/wasel-ui/WaselLogo';
import { useIframeSafeNavigate } from '../../hooks/useIframeSafeNavigate';
import { lockBodyScroll } from '../../utils/bodyScrollLock';
import {
  getVisibleNavItems,
  isVisibleNavGroup,
  PRODUCT_NAV_GROUPS,
  type NavGroup,
} from '../waselRootConfig';
import { CurrencyService } from '../../utils/currency';
import { C,  F, GRAD, R  } from '../../utils/wasel-ds';
import { CurrencySwitcher, LangToggle } from './controls';
import { Badge, SocialLinks, getDrawerSectionLabel } from './shared';

export function NavDropdown({
  group,
  onNavigate,
  align,
  ar,
  isAuthenticated,
}: {
  group: NavGroup;
  onNavigate: (path: string) => void;
  align?: 'left' | 'center' | 'right';
  ar: boolean;
  isAuthenticated: boolean;
}) {
  if ('direct' in group && group.direct) {return null;}
  const items = getVisibleNavItems(group, isAuthenticated);
  if (!items.length) {return null;}
  const posStyle: React.CSSProperties =
    align === 'right'
      ? { right: 0 }
      : align === 'left'
        ? { left: 0 }
        : { left: '50%', transform: 'translateX(-50%)' };
  const cols =
    items.length <= 2 ? 'repeat(2,1fr)' : items.length === 3 ? 'repeat(3,1fr)' : 'repeat(2,1fr)';

  return (
    <div
      role="menu"
      style={{
        position: 'absolute',
        top: 'calc(100% + 10px)',
        ...posStyle,
        background: 'rgba(8,22,35,0.98)',
        border: '1px solid var(--border)',
        borderRadius: 18,
        boxShadow: '0 24px 64px rgba(8,29,57,0.65)',
        padding: 12,
        minWidth: 380,
        display: 'grid',
        gridTemplateColumns: cols,
        gap: 8,
        zIndex: 1000,
        animation: 'fade-in 0.15s ease',
      }}
    >
      {items.map(item => (
        <button
          key={item.label}
          role="menuitem"
          tabIndex={0}
          onClick={() => { void onNavigate(item.path); }}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigate(item.path);
            }
          }}
          className="wrl-dropdown-item"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 4,
            padding: '11px 13px',
            borderRadius: 12,
            background: 'var(--card)',
            border: '1px solid var(--border)',
            cursor: 'pointer',
            textAlign: ar ? 'right' : 'left',
            transition: 'all 0.14s ease',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: item.color,
                boxShadow: `0 0 10px ${item.color}55`,
                flexShrink: 0,
              }}
            />
            {item.badge && <Badge label={ar && item.badge === 'LIVE' ? 'مباشر' : item.badge} color={item.color} />}
          </div>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--foreground)', fontFamily: F }}>
            {ar ? item.labelAr : item.label}
          </div>
          <div style={{ fontSize: '0.7rem', color: 'var(--muted-foreground)', fontFamily: F, lineHeight: 1.4 }}>
            {ar ? item.descAr : item.desc}
          </div>
        </button>
      ))}
    </div>
  );
}

export function UserMenu({
  user,
  onSignOut,
  ar,
}: {
  user: { name: string; email: string; trips: number; balance: number };
  onSignOut: () => void;
  ar: boolean;
}) {
  const [open, setOpen] = useState(false);
  const nav = useIframeSafeNavigate();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {setOpen(false);}
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const initials = user.name
    .split(' ')
    .map(w => w[0] || '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const firstName = user.name.split(' ')[0];
  const balanceDisplay = CurrencyService.getInstance().formatFromJOD(user.balance);
  const menuItems = [
    { label: ar ? 'النشاط' : 'Activity', icon: Activity, path: '/my-trips', color: C.cyan },
    { label: ar ? 'المحفظة' : 'Wallet', icon: Wallet, path: '/wallet', color: C.gold },
    { label: ar ? 'الثقة' : 'Trust', icon: ShieldCheck, path: '/trust', color: C.green },
    { label: ar ? 'الملف' : 'Profile', icon: UserCircle2, path: '/profile', color: C.cyan },
    { label: ar ? 'الإعدادات' : 'Settings', icon: Settings, path: '/settings', color: C.blue },
    { label: ar ? 'واصل بلس' : 'Wasel Plus', icon: Sparkles, path: '/plus', color: C.gold },
  ];

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => { void setOpen(o => !o); }}
        aria-haspopup="true"
        aria-expanded={open}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '5px 12px 5px 5px',
          borderRadius: 9999,
          background: open ? C.cyanDim : 'var(--card)',
          border: `1px solid ${open ? 'var(--border)' : 'var(--border)'}`,
          cursor: 'pointer',
          transition: 'all 0.15s',
        }}
      >
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            background: GRAD,
            boxShadow: '0 0 0 1.5px rgba(88,221,255,0.28)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.68rem',
            fontWeight: 800,
            color: 'var(--background)',
            flexShrink: 0,
          }}
        >
          {initials}
        </div>
        <span
          style={{
            fontSize: '0.82rem',
            fontWeight: 600,
            color: 'var(--foreground)',
            fontFamily: F,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            maxWidth: 80,
          }}
        >
          {firstName}
        </span>
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            insetInlineEnd: 0,
            width: 272,
            background: 'rgba(8,22,35,0.98)',
            border: '1px solid var(--border)',
            borderRadius: 16,
            boxShadow: '0 24px 64px rgba(8,29,57,0.75)',
            overflow: 'hidden',
            animation: 'fade-in 0.15s ease',
            zIndex: 1000,
          }}
        >
          <div
            style={{
              padding: '14px 16px',
              background: 'linear-gradient(180deg, rgba(88,221,255,0.08), rgba(11,29,45,0.18))',
              borderBottom: `1px solid ${'var(--border)'}`,
            }}
          >
            <div style={{ fontWeight: 700, color: 'var(--foreground)', fontSize: '0.875rem', fontFamily: F }}>
              {user.name}
            </div>
            <div style={{ fontSize: '0.68rem', color: 'var(--muted-foreground)', fontFamily: F, marginTop: 1 }}>
              {user.email}
            </div>
            <div
              style={{
                display: 'flex',
                gap: 0,
                marginTop: 12,
                background: 'var(--card)',
                borderRadius: 10,
                overflow: 'hidden',
                border: '1px solid var(--border)',
              }}
            >
              <div
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  borderInlineEnd: `1px solid ${'var(--border)'}`,
                }}
              >
                <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--foreground)', fontFamily: F }}>
                  {user.trips}
                </div>
                <div
                  style={{
                    fontSize: '0.58rem',
                    color: 'var(--muted-foreground)',
                    fontFamily: F,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                  }}
                >
                  {ar ? 'الرحلات' : 'Trips'}
                </div>
              </div>
              <div style={{ flex: 1, padding: '8px 12px' }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: C.gold, fontFamily: F }}>
                  {balanceDisplay}
                </div>
                <div
                  style={{
                    fontSize: '0.58rem',
                    color: 'var(--muted-foreground)',
                    fontFamily: F,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                  }}
                >
                  {ar ? 'المحفظة' : 'Wallet'}
                </div>
              </div>
            </div>
          </div>
          {menuItems.map(item => (
            <button
              key={item.label}
              role="menuitem"
              onClick={() => {
                nav(item.path);
                setOpen(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                width: '100%',
                padding: '10px 16px',
                background: 'transparent',
                border: 'none',
                textAlign: ar ? 'right' : 'left',
                fontSize: '0.82rem',
                fontWeight: 500,
                color: 'var(--muted-foreground)',
                fontFamily: F,
                cursor: 'pointer',
              }}
            >
              <item.icon size={15} color={item.color} />
              {item.label}
            </button>
          ))}
          <div style={{ height: 1, background: 'var(--border)', margin: '0 16px' }} />
          <button
            onClick={() => {
              onSignOut();
              setOpen(false);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              width: '100%',
              padding: '10px 16px',
              background: 'transparent',
              border: 'none',
              textAlign: ar ? 'right' : 'left',
              fontSize: '0.82rem',
              fontWeight: 600,
              color: 'var(--destructive)',
              fontFamily: F,
              cursor: 'pointer',
            }}
          >
            <X size={16} />
            {ar ? 'تسجيل الخروج' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}

export function MobileDrawer({
  open,
  onClose,
  onNavigate,
  user,
  onSignOut,
  ar,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (p: string) => void;
  user: { name: string; email: string } | null;
  onSignOut: () => void;
  ar: boolean;
}) {
  const isAuthenticated = Boolean(user);

  useEffect(() => {
    if (!open) {return undefined;}
    return lockBodyScroll();
  }, [open]);

  if (!open) {return null;}

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        background: 'rgba(8,29,57,0.75)',
        contain: 'layout style',
      }}
      onClick={() => { void onClose(); }}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          insetInlineEnd: 0,
          width: 300,
          height: '100dvh',
          minHeight: '-webkit-fill-available',
          background: 'var(--background)',
          borderInlineStart: `1px solid ${'var(--border)'}`,
          boxShadow: ar ? '20px 0 60px rgba(8,29,57,0.7)' : '-20px 0 60px rgba(8,29,57,0.7)',
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          display: 'flex',
          flexDirection: 'column',
          transform: 'translateZ(0)',
          willChange: 'transform',
        }}
        onClick={e => e.stopPropagation()}
      >
        <div
          style={{
            padding: '16px 20px',
            borderBottom: `1px solid ${'var(--border)'}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexShrink: 0,
          }}
        >
          <WaselLogo size={36} theme="light" variant="full" />
          <button
            onClick={() => { void onClose(); }}
            aria-label={ar ? 'إغلاق القائمة' : 'Close menu'}
            style={{
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: R.md,
              width: 32,
              height: 32,
              cursor: 'pointer',
              color: 'var(--muted-foreground)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={16} />
          </button>
        </div>
        <div
          style={{
            padding: '10px 20px',
            borderBottom: `1px solid ${'var(--border)'}`,
            display: 'flex',
            gap: 8,
            alignItems: 'center',
          }}
        >
          <LangToggle />
          {isAuthenticated && <CurrencySwitcher ar={ar} />}
        </div>
        {user && (
          <div
            style={{
              padding: '14px 20px',
              background: 'linear-gradient(180deg, rgba(88,221,255,0.08), rgba(11,29,45,0.18))',
              borderBottom: `1px solid ${'var(--border)'}`,
            }}
          >
            <div style={{ fontWeight: 700, color: 'var(--foreground)', fontFamily: F, fontSize: '0.9rem' }}>
              {user.name}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--muted-foreground)', fontFamily: F }}>
              {user.email}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <Badge label={ar ? 'ثقة' : 'TRUST'} color={C.green} />
              <Badge label={ar ? 'مباشر' : 'LIVE'} color={C.gold} />
            </div>
          </div>
        )}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {PRODUCT_NAV_GROUPS.filter(group => isVisibleNavGroup(group, isAuthenticated)).map(
            group => (
              <div
                key={group.id}
                style={{ padding: '12px 20px', borderBottom: `1px solid ${'var(--border)'}` }}
              >
                <div
                  style={{
                    fontSize: '0.6rem',
                    fontWeight: 700,
                    color: 'var(--muted-foreground)',
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                    marginBottom: 8,
                    fontFamily: F,
                  }}
                >
                  {getDrawerSectionLabel(group.id, ar)}
                </div>
                {'direct' in group && group.direct ? (
                  <button
                    onClick={() => {
                      onNavigate((group as { path: string }).path);
                      onClose();
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 12,
                      padding: '10px 0',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      width: '100%',
                      textAlign: ar ? 'right' : 'left',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: 8,
                        height: 8,
                        marginTop: 8,
                        borderRadius: '50%',
                        background: (group as { color?: string }).color,
                        boxShadow: `0 0 12px ${(group as { color?: string }).color ?? C.gold}55`,
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ display: 'grid', gap: 4, flex: 1 }}>
                      <span
                        style={{
                          fontSize: '0.875rem',
                          fontWeight: 700,
                          color: 'var(--foreground)',
                          fontFamily: F,
                        }}
                      >
                        {ar ? group.labelAr : group.label}
                      </span>
                      <span
                        style={{
                          fontSize: '0.72rem',
                          color: 'var(--muted-foreground)',
                          fontFamily: F,
                          lineHeight: 1.5,
                        }}
                      >
                        {ar
                          ? (group as { descAr?: string }).descAr
                          : (group as { desc?: string }).desc}
                      </span>
                    </span>
                    {(group as { badge?: string }).badge && (
                      <Badge
                        label={
                          ar && (group as { badge?: string }).badge === 'LIVE'
                            ? 'مباشر'
                            : (group as { badge?: string }).badge ?? ''
                        }
                      />
                    )}
                  </button>
                ) : (
                  getVisibleNavItems(group, isAuthenticated).map(item => (
                    <button
                      key={item.label}
                      onClick={() => {
                        onNavigate(item.path);
                        onClose();
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '8px 0',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        width: '100%',
                        textAlign: ar ? 'right' : 'left',
                      }}
                    >
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: item.color,
                          boxShadow: `0 0 10px ${item.color}55`,
                          flexShrink: 0,
                        }}
                      />
                      <span
                        style={{
                          fontSize: '0.84rem',
                          fontWeight: 500,
                          color: 'var(--muted-foreground)',
                          fontFamily: F,
                        }}
                      >
                        {ar ? item.labelAr : item.label}
                      </span>
                      {item.badge && <Badge label={ar && item.badge === 'LIVE' ? 'مباشر' : item.badge} color={item.color} />}
                    </button>
                  ))
                )}
              </div>
            ),
          )}
        </div>
        <div
          style={{ padding: '16px 20px', flexShrink: 0, borderTop: `1px solid ${'var(--border)'}` }}
        >
          <SocialLinks ar={ar} variant="drawer" />
          {user ? (
            <button
              onClick={() => {
                onSignOut();
                onClose();
              }}
              style={{
                width: '100%',
                height: 42,
                borderRadius: R.md,
                background: 'var(--destructive)',
                border: `1px solid var(--destructive)55`,
                color: 'var(--destructive)',
                fontWeight: 700,
                fontFamily: F,
                fontSize: '0.875rem',
                cursor: 'pointer',
              }}
            >
              {ar ? 'تسجيل الخروج' : 'Sign out'}
            </button>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                onClick={() => {
                  onNavigate('/auth');
                  onClose();
                }}
                style={{
                  height: 42,
                  borderRadius: R.md,
                  background: 'transparent',
                  border: `1.5px solid ${'var(--border)'}`,
                  color: 'var(--foreground)',
                  fontWeight: 600,
                  fontFamily: F,
                  fontSize: '0.875rem',
                  cursor: 'pointer',
                }}
              >
                {ar ? 'تسجيل الدخول' : 'Sign in'}
              </button>
              <button
                onClick={() => {
                  onNavigate('/app/auth?tab=register');
                  onClose();
                }}
                style={{
                  height: 42,
                  borderRadius: R.md,
                  background: GRAD,
                  border: 'none',
                  color: 'var(--background)',
                  fontWeight: 700,
                  fontFamily: F,
                  fontSize: '0.875rem',
                  cursor: 'pointer',
                }}
              >
                {ar ? 'ابدأ مجانًا' : 'Get started free'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}



