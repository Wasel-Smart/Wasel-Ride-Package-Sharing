#!/usr/bin/env node

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ALLOWED_OAUTH_DOMAINS = ['accounts.google.com', 'facebook.com', 'localhost'];

function isValidOAuthUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') { return false; }
    if (parsed.hostname === 'localhost') { return true; }
    return ALLOWED_OAUTH_DOMAINS.some(d => parsed.hostname === d || parsed.hostname.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

// OAuth client credentials belong in Supabase Auth > Sign In / Providers,
// not in VITE_* browser variables or Vercel server environment variables.
// Requiring app-side client IDs/secrets here caused false failures and encouraged
// exposing provider credentials to the browser.
const REQUIRED_ENV_VARS = {
  client: ['VITE_SUPABASE_URL', 'VITE_AUTH_CALLBACK_PATH'],
  server: [],
};

const COLORS = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  blue: '\x1b[34m',
};

function log(message, color = 'reset') {
  console.log(`${COLORS[color]}${message}${COLORS.reset}`);
}

function checkEnvFile() {
  log('\n📋 Checking .env file...', 'cyan');

  const envPath = join(process.cwd(), '.env');
  if (!existsSync(envPath)) {
    // CI never has a local .env (real env files must not exist there). Secrets live
    // in CI/provider settings, so the presence check is meaningless in that context.
    // The structural checks below (config.toml, auth files, implementation) still run.
    if (process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true') {
      log('ℹ️  CI run: no .env file expected. Skipping variable presence checks.', 'yellow');
      return true;
    }
    log('❌ .env file not found', 'red');
    log('   Create .env from .env.example', 'yellow');
    return false;
  }

  log('✅ .env file exists', 'green');

  const envContent = readFileSync(envPath, 'utf-8');
  const envVars = {};
  // Split on /\r?\n/, not '\n': a CRLF file leaves a trailing \r on every line and
  // `.` does not match \r in JS, so `/^([^=]+)=(.*)$/` silently matched nothing
  // and the script reported every OAuth variable as "Not configured" while the
  // app was configured correctly.
  for (const line of envContent.split(/\r?\n/)) {
    const match = line.match(/^\s*([^#=\s][^=]*)=(.*)$/);
    if (match) {
      envVars[match[1].trim()] = match[2].trim();
    }
  }

  let allValid = true;

  log('\n🔍 Checking client-side OAuth variables:', 'cyan');
  for (const varName of REQUIRED_ENV_VARS.client) {
    const value = envVars[varName];
    const isSet = value && value !== '' && !value.startsWith('your-') && !value.includes('PASTE_YOUR');
    if (isSet) {
      log(`✅ ${varName}`, 'green');
    } else {
      log(`❌ ${varName} - Not configured`, 'red');
      allValid = false;
    }
  }

  log('\n🔒 Checking server-side OAuth secrets:', 'cyan');
  for (const varName of REQUIRED_ENV_VARS.server) {
    const value = envVars[varName];
    const isSet = value && value !== '' && !value.startsWith('your-') && !value.includes('PASTE_YOUR');
    if (isSet) {
      log(`✅ ${varName}`, 'green');
    } else {
      log(`❌ ${varName} - Not configured`, 'red');
      allValid = false;
    }
  }

  return allValid;
}

function checkSupabaseConfig() {
  log('\n📋 Checking Supabase config.toml...', 'cyan');

  const configPath = join(process.cwd(), 'supabase', 'config.toml');
  if (!existsSync(configPath)) {
    log('❌ supabase/config.toml not found', 'red');
    return false;
  }

  log('✅ config.toml exists', 'green');

  const configContent = readFileSync(configPath, 'utf-8');
  const hasGoogleConfig = configContent.includes('[auth.external.google]');
  const hasFacebookConfig = configContent.includes('[auth.external.facebook]');
  const hasOAuthServerConfig = configContent.includes('[auth.oauth_server]');
  const googleEnabled = configContent.match(/\[auth\.external\.google\][^[]*enabled\s*=\s*true/);
  const facebookEnabled = configContent.match(/\[auth\.external\.facebook\][^[]*enabled\s*=\s*true/);
  const oauthServerEnabled = configContent.match(/\[auth\.oauth_server\][^[]*enabled\s*=\s*true/);
  const oauthConsentPath = configContent.match(/\[auth\.oauth_server\][^[]*authorization_url_path\s*=\s*"\/oauth\/consent"/);

  log('\n🔍 Checking OAuth provider configuration:', 'cyan');

  if (hasGoogleConfig && googleEnabled) {
    log('✅ Google OAuth enabled', 'green');
  } else if (hasGoogleConfig) {
    log('⚠️  Google OAuth configured but not enabled', 'yellow');
  } else {
    log('❌ Google OAuth not configured', 'red');
  }

  if (hasFacebookConfig && facebookEnabled) {
    log('✅ Facebook OAuth enabled', 'green');
  } else if (hasFacebookConfig) {
    log('⚠️  Facebook OAuth configured but not enabled', 'yellow');
  } else {
    log('❌ Facebook OAuth not configured', 'red');
  }

  if (hasOAuthServerConfig && oauthServerEnabled && oauthConsentPath) {
    log('✅ OAuth 2.1 server enabled with /oauth/consent authorization path', 'green');
  } else {
    log('❌ OAuth 2.1 server or /oauth/consent path is missing', 'red');
  }

  // Both social providers and the first-party OAuth server are required.
  return Boolean(
    hasGoogleConfig && googleEnabled && hasFacebookConfig && facebookEnabled &&
    hasOAuthServerConfig && oauthServerEnabled && oauthConsentPath,
  );
}

function readEnvVars() {
  const envPath = join(process.cwd(), '.env');
  if (!existsSync(envPath)) {
    // No local .env (normal in CI): fall back to the process environment.
    return { ...process.env };
  }

  const envVars = {};
  for (const line of readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
    const match = line.match(/^\s*([^#=\s][^=]*)=(.*)$/);
    if (match) {
      envVars[match[1].trim()] = match[2].trim();
    }
  }
  return envVars;
}

// The provider never sees this app's URL. signInWithOAuth sends the browser to
// supabase.co/auth/v1/authorize, which 302s to Google/Facebook with
// `${supabaseUrl}/auth/v1/callback` as `redirect_uri` and our app URL only as
// `redirect_to`. If that Supabase callback is missing from the provider
// console, the provider answers `redirect_uri_mismatch` and the user never
// reaches the app at all — which is why the callback path is not the thing to
// check here.
function providerRedirectUri(envVars) {
  const supabaseUrl = (envVars.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  return supabaseUrl ? `${supabaseUrl}/auth/v1/callback` : '';
}

async function checkLiveProviders(envVars) {
  log('\n🌐 Checking live Supabase provider settings...', 'cyan');

  const supabaseUrl = (envVars.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const apiKey = envVars.VITE_SUPABASE_PUBLISHABLE_KEY || envVars.VITE_SUPABASE_ANON_KEY || '';

  if (!supabaseUrl || !apiKey) {
    log('⚠️  VITE_SUPABASE_URL / anon key missing - live check SKIPPED', 'yellow');
    return 'skipped';
  }

  try {
    // sb_publishable_ keys are opaque, not JWTs: sending one as a Bearer token makes
    // the gateway answer 401 even though the key is valid. Only legacy JWT keys may
    // be sent in Authorization.
    const headers = apiKey.startsWith('eyJ')
      ? { apikey: apiKey, Authorization: `Bearer ${apiKey}` }
      : { apikey: apiKey };
    const response = await fetch(`${supabaseUrl}/auth/v1/settings`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });

    if (response.status === 401 || response.status === 403) {
      // A rejected key means every sign-in against this project fails, so this is a
      // real failure, not something to skip. (It used to be reported as a pass.)
      log(`❌ Supabase rejected the configured public key (HTTP ${response.status}).`, 'red');
      log('   Copy the Publishable key from Supabase → Project Settings → API Keys.', 'yellow');
      return false;
    }

    if (!response.ok) {
      log(`⚠️  Auth settings returned HTTP ${response.status} - live check SKIPPED`, 'yellow');
      return 'skipped';
    }

    const { external = {} } = await response.json();
    let allEnabled = true;
    for (const provider of ['google', 'facebook']) {
      if (external[provider] === true) {
        log(`✅ ${provider} enabled on the Supabase project`, 'green');
      } else {
        log(`❌ ${provider} is NOT enabled on the Supabase project`, 'red');
        allEnabled = false;
      }
    }
    return allEnabled;
  } catch (error) {
    log(`⚠️  Could not reach the Supabase auth service (${error.message}) - live check SKIPPED`, 'yellow');
    return 'skipped';
  }
}


async function checkLiveOAuthServer(envVars) {
  log('\n🌐 Checking the live OAuth 2.1 / OIDC discovery document...', 'cyan');
  const supabaseUrl = (envVars.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  if (!supabaseUrl) {
    log('⚠️  VITE_SUPABASE_URL missing - live OAuth server check SKIPPED', 'yellow');
    return 'skipped';
  }

  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/.well-known/openid-configuration`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      log(`❌ OIDC discovery returned HTTP ${response.status}; OAuth server is not verified as enabled.`, 'red');
      return false;
    }

    const metadata = await response.json();
    const issuer = `${supabaseUrl}/auth/v1`;
    const signingAlgorithms = Array.isArray(metadata.id_token_signing_alg_values_supported)
      ? metadata.id_token_signing_alg_values_supported
      : [];
    const challengeMethods = Array.isArray(metadata.code_challenge_methods_supported)
      ? metadata.code_challenge_methods_supported
      : [];
    const checks = [
      metadata.issuer === issuer,
      metadata.authorization_endpoint === `${issuer}/oauth/authorize`,
      metadata.token_endpoint === `${issuer}/oauth/token`,
      metadata.userinfo_endpoint === `${issuer}/oauth/userinfo`,
      metadata.jwks_uri === `${issuer}/.well-known/jwks.json`,
      challengeMethods.includes('S256'),
      signingAlgorithms.includes('RS256') || signingAlgorithms.includes('ES256'),
    ];
    if (checks.every(Boolean)) {
      log('✅ Live OIDC endpoints, PKCE S256, and asymmetric ID-token signing are configured', 'green');
      return true;
    }
    log('❌ Live OIDC discovery is incomplete: verify issuer/endpoints, PKCE S256, and RS256 or ES256 ID-token signing.', 'red');
    return false;
  } catch (error) {
    log(`⚠️  Could not reach the live OIDC discovery endpoint (${error.message}) - check SKIPPED`, 'yellow');
    return 'skipped';
  }
}

function checkProviderRedirectUri(envVars) {
  log('\n🔗 Checking the provider-facing redirect URI...', 'cyan');

  const redirectUri = providerRedirectUri(envVars);
  if (!redirectUri) {
    if (process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true') {
      log('ℹ️  CI run: VITE_SUPABASE_URL not provided. Skipping redirect URI derivation.', 'yellow');
      return true;
    }
    log('❌ Could not derive the provider redirect URI (VITE_SUPABASE_URL missing)', 'red');
    return false;
  }

  const appOrigin = envVars.VITE_APP_URL || envVars.VITE_APP_ORIGIN || '(unset)';
  const appCallback = `${appOrigin}${envVars.VITE_AUTH_CALLBACK_PATH || '/app/auth/callback'}`;

  log('   Provider `redirect_uri` (what Google/Facebook must whitelist):', 'cyan');
  log(`     ${redirectUri}`, 'blue');
  log('   App `redirect_to` (where the code is finally delivered):', 'cyan');
  log(`     ${appCallback}`, 'blue');
  log('   These are different URLs by design. Verify the first one is registered:', 'yellow');
  log('     Google   → APIs & Services → Credentials → Authorized redirect URIs', 'yellow');
  log('     Facebook → Developers → Settings → Valid OAuth Redirect URIs', 'yellow');
  log('     Supabase → Authentication → URL Configuration → Redirect URLs (the second one)', 'yellow');
  log('   A missing entry surfaces as `redirect_uri_mismatch` on the provider page.', 'yellow');

  return true;
}

function checkAuthFiles() {
  log('\n📋 Checking authentication files...', 'cyan');

  const files = [
    'src/contexts/AuthContext.tsx',
    'src/pages/WaselAuth.tsx',
    'src/pages/OAuthConsent.tsx',
    'src/utils/oauthErrors.ts',
  ];

  let allExist = true;
  for (const file of files) {
    const filePath = join(process.cwd(), file);
    if (existsSync(filePath)) {
      log(`✅ ${file}`, 'green');
    } else {
      log(`❌ ${file} - Missing`, 'red');
      allExist = false;
    }
  }

  return allExist;
}

function checkOAuthImplementation() {
  log('\n📋 Checking OAuth implementation...', 'cyan');

  const authContextPath = join(process.cwd(), 'src/contexts/auth/AuthContext.tsx');
  const legacyAuthContextPath = join(process.cwd(), 'src/contexts/AuthContext.tsx');
  const authContextPathToUse = existsSync(authContextPath) ? authContextPath : legacyAuthContextPath;

  if (!existsSync(authContextPathToUse)) {
    log('❌ AuthContext.tsx not found', 'red');
    return false;
  }

  const authContent = readFileSync(authContextPathToUse, 'utf-8');
  const consentPath = join(process.cwd(), 'src/pages/OAuthConsent.tsx');
  const routesPath = join(process.cwd(), 'src/wasel-routes.tsx');
  const consentContent = existsSync(consentPath) ? readFileSync(consentPath, 'utf-8') : '';
  const routesContent = existsSync(routesPath) ? readFileSync(routesPath, 'utf-8') : '';

  const checks = [
    { name: 'Google sign-in method', check: authContent.includes('signInWithGoogle') },
    { name: 'Facebook sign-in method', check: authContent.includes('signInWithFacebook') },
    { name: 'OAuth helper function', check: authContent.includes('signInWithOAuthProvider') },
    { name: 'Enhanced OAuth error handling', check: authContent.includes('parseOAuthError') },
    { name: 'OAuth consent request lookup', check: consentContent.includes('getAuthorizationDetails') },
    { name: 'OAuth consent approval and denial', check: consentContent.includes('approveAuthorization') && consentContent.includes('denyAuthorization') },
    { name: 'Public /oauth/consent route', check: routesContent.includes("path: '/oauth/consent'") },
  ];

  let allPassed = true;
  for (const { name, check } of checks) {
    if (check) {
      log(`✅ ${name}`, 'green');
    } else {
      log(`❌ ${name}`, 'red');
      allPassed = false;
    }
  }

  void isValidOAuthUrl;
  return allPassed;
}

function printSummary(results) {
  log('\n' + '='.repeat(60), 'cyan');
  log('📊 OAuth Configuration Summary', 'cyan');
  log('='.repeat(60), 'cyan');

  // CI intentionally has no provider credentials. Keep the live status visibly
  // unverified, while allowing the deterministic static checks to gate CI. A local
  // run without a live check still fails so developers cannot mistake it for proof.
  const ciRun = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';
  const allPassed = Object.entries(results).every(([name, result]) =>
    result === true || (ciRun && ['Live Providers', 'Live OAuth Server'].includes(name) && result === 'skipped'),
  );
  const liveProvidersUnverified = results['Live Providers'] === 'skipped';
  const liveOAuthServerUnverified = results['Live OAuth Server'] === 'skipped';
  for (const [check, passed] of Object.entries(results)) {
    if (passed === 'skipped') {
      log(`⚠️  ${check} (skipped - not verified)`, 'yellow');
      continue;
    }
    const status = passed ? '✅' : '❌';
    const color = passed ? 'green' : 'red';
    log(`${status} ${check}`, color);
  }

  log('\n' + '='.repeat(60), 'cyan');
  if (allPassed) {
    if (liveProvidersUnverified || liveOAuthServerUnverified) {
      log('✅ Static OAuth checks passed; one or more live Supabase OAuth checks remain UNVERIFIED.', 'green');
    } else {
      log('🎉 All OAuth checks passed, including the live provider check.', 'green');
    }
    log('\n📚 Next steps:', 'cyan');
    log('   1. Start your dev server: npm run dev', 'blue');
    log('   2. Test Google sign-in at /app/auth', 'blue');
    log('   3. Test Facebook sign-in at /app/auth', 'blue');
    log('   4. Run OAuth tests: npm run test:e2e:oauth', 'blue');
  } else {
    log('⚠️  Some OAuth checks failed', 'yellow');
    log('   Review the errors above and fix configuration.', 'yellow');
    log('\n📚 Resources:', 'cyan');
    log('   • Setup guide: docs/oauth-setup-guide.md', 'blue');
    log('   • Environment example: .env.example', 'blue');
    log('   • Supabase config: supabase/config.toml', 'blue');
  }
  log('='.repeat(60) + '\n', 'cyan');

  return allPassed;
}

async function main() {
  log('\n🔐 Wasel OAuth Configuration Verification', 'cyan');
  log('='.repeat(60) + '\n', 'cyan');

  const envVars = readEnvVars();

  const results = {
    'Environment Variables': checkEnvFile(),
    'Supabase Configuration': checkSupabaseConfig(),
    'Provider Redirect URI': checkProviderRedirectUri(envVars),
    'Live Providers': await checkLiveProviders(envVars),
    'Live OAuth Server': await checkLiveOAuthServer(envVars),
    'Authentication Files': checkAuthFiles(),
    'OAuth Implementation': checkOAuthImplementation(),
  };

  const allPassed = printSummary(results);
  // Do not call process.exit(): the live provider check leaves an undici
  // keep-alive socket open, and forcing an exit while it is still pending
  // crashes node on Windows (0xC0000409). Setting exitCode lets it drain.
  process.exitCode = allPassed ? 0 : 1;
}

main().catch((error) => {
  log(`\n❌ Verification crashed: ${error.stack || error.message}`, 'red');
  process.exitCode = 1;
});