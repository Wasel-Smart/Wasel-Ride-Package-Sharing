import { addCSRFHeader } from '../../utils/csrf';
import { publicAnonKey } from './api-resolver';

export function createEdgeHeaders(
  headers?: HeadersInit,
  userToken?: string,
  includeCSRF = true,
): Headers {
  let headersInit = headers ?? {};

  if (includeCSRF) {
    headersInit = addCSRFHeader(headersInit);
  }

  const finalHeaders = new Headers(headersInit);

  // The publishable key identifies the project at the Edge gateway; it is not
  // a user credential and must never be sent as a bearer token. Protected
  // handlers validate the user's signed access token in Authorization.
  if (publicAnonKey) {
    finalHeaders.set('apikey', publicAnonKey);
  }

  if (userToken) {
    finalHeaders.set('Authorization', `Bearer ${userToken}`);
  }

  return finalHeaders;
}

/**
 * Supabase's Edge gateway requires an Authorization header even when JWT
 * verification is disabled for a public health route. Its health handler does
 * not authenticate or authorize with this value; the public project key only
 * satisfies the gateway's header requirement. Keep this separate from normal
 * requests so protected routes never mistake the project key for a user token.
 */
export function createEdgeHealthHeaders(): Headers {
  const headers = createEdgeHeaders();
  if (publicAnonKey && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${publicAnonKey}`);
  }
  return headers;
}
