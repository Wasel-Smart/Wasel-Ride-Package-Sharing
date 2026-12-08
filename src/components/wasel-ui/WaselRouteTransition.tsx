import { useEffect, type ReactNode } from 'react';
import { useLocation, useNavigationType } from 'react-router';

/**
 * Keep the initial route visible immediately and use the View Transitions API
 * (with a compositor-only CSS fallback) for later navigations.
 */
export function WaselRouteTransition({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigationType = useNavigationType();

  useEffect(() => {
    if (navigationType === 'POP') {return;}
    const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
    if (typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(() => {});
    }
  }, [location.pathname, navigationType]);

  return (
    <div
      key={location.pathname}
      className={navigationType === 'POP' ? undefined : 'wasel-route-enter'}
      style={{ width: '100%' }}
    >
      {children}
    </div>
  );
}
