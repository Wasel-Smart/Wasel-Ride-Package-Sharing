#!/usr/bin/env node

/**
 * Verify the Waseljo OAuth client using Supabase Auth's server-only Admin API.
 * This script must run in a trusted operator environment. Never expose
 * SUPABASE_SECRET_KEY to browser code, VITE_* variables, or client bundles.
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || '';
const WASELJO_OAUTH_CLIENT_ID =
  process.env.WASELJO_OAUTH_CLIENT_ID || '47e68b97-5a6e-4022-a4c6-624131a99611';

async function main() {
  if (!SUPABASE_URL) {
    throw new Error('Set SUPABASE_URL (or VITE_SUPABASE_URL) before running this verification.');
  }
  if (!SUPABASE_SECRET_KEY) {
    throw new Error('Set SUPABASE_SECRET_KEY in the operator environment. Do not put it in VITE_* or commit it.');
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await supabase.auth.admin.oauth.getClient(WASELJO_OAUTH_CLIENT_ID);
  if (error) {
    throw new Error(`Supabase could not retrieve the Waseljo OAuth client: ${error.message}`);
  }
  if (!data || data.client_id !== WASELJO_OAUTH_CLIENT_ID) {
    throw new Error('Supabase returned no matching OAuth client for the configured Waseljo ID.');
  }

  const redirectUris = Array.isArray(data.redirect_uris)
    ? data.redirect_uris.map(String)
    : [];
  const expectedRedirectUris = [
    'https://wasel14.online/callback',
    'https://wasel14.online/',
  ];
  const actualSorted = [...redirectUris].sort();
  const expectedSorted = [...expectedRedirectUris].sort();

  if (data.name !== 'Waseljo') {
    throw new Error('The supplied OAuth client ID is not registered under the expected Waseljo name.');
  }
  if (data.client_type !== 'public' || data.token_endpoint_auth_method !== 'none') {
    throw new Error('Waseljo must remain a public PKCE client with token_endpoint_auth_method=none.');
  }
  if (
    actualSorted.length !== expectedSorted.length ||
    actualSorted.some((uri, index) => uri !== expectedSorted[index])
  ) {
    throw new Error('Waseljo redirect URIs do not match the reviewed production callback allowlist.');
  }

  console.log('Waseljo OAuth client verified.');
  console.log(JSON.stringify({
    client_id: data.client_id,
    name: data.name,
    client_type: data.client_type,
    token_endpoint_auth_method: data.token_endpoint_auth_method,
    redirect_uris: redirectUris,
  }, null, 2));
  console.log('Client secret is intentionally never read or printed.');
}

main().catch((error) => {
  console.error(`OAuth client verification failed: ${error.message}`);
  process.exitCode = 1;
});
