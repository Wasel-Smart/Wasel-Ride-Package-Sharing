/**
 * Minimal Sentry surface for the web app.
 *
 * monitoring.ts lazy-loads THIS module instead of `@sentry/react`. Importing the
 * whole `@sentry/react` namespace (`await import('@sentry/react')` + storing the
 * result) makes the bundler keep every re-export, which pulled Session Replay,
 * Feedback and replay-canvas into a ~350 KB chunk even though replay sample
 * rates are 0 and no replay integration is registered. Named imports from
 * `@sentry/browser` let tree-shaking drop everything we do not call.
 *
 * Only add exports here that monitoring.ts really uses. If you ever need Replay
 * or Feedback, add them deliberately and accept the bundle cost.
 */
export {
  init,
  captureException,
  captureMessage,
  addBreadcrumb,
  startInactiveSpan,
} from '@sentry/browser';
