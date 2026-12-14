#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PROJECT_ROOT = path.resolve(process.cwd());
const env = { ...process.env };
const ENV_FILES = ['.env', '.env.local', '.env.production', '.env.production.local'];

function expandHome(value) {
  if (value === '~') return os.homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(os.homedir(), value.slice(2));
  }
  return value;
}

function isInside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function loadEnvFile(filePath, { allowExternal = false } = {}) {
  const resolved = path.resolve(expandHome(filePath));
  if (!allowExternal && !isInside(PROJECT_ROOT, resolved)) {
    throw new Error('Refusing to read an environment file outside the project root.');
  }
  if (!fs.existsSync(resolved)) return;
  if (!fs.statSync(resolved).isFile()) {
    throw new Error('Environment file path is not a regular file.');
  }

  for (const rawLine of fs.readFileSync(resolved, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line;
    const separatorIndex = normalized.indexOf('=');
    if (separatorIndex <= 0) continue;

    const key = normalized.slice(0, separatorIndex).trim();
    if (!/^[A-Z_][A-Z0-9_]*$/.test(key) || env[key]) continue;

    let value = normalized.slice(separatorIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
}

// Process environment wins; the external secrets directory wins over repository .env files.
const secretsDir = expandHome(env.WASEL_ENV_DIR || path.join(os.homedir(), '.wasel-secrets'));
const configuredSecretsFile = env.WASEL_ENV_FILE?.trim()
  ? expandHome(env.WASEL_ENV_FILE.trim())
  : path.join(secretsDir, 'edge-secrets.env');
loadEnvFile(configuredSecretsFile, { allowExternal: true });

// Backward-compatible fallback for older local secret directories.
const legacySecretsFile = path.join(secretsDir, '.env');
if (path.resolve(legacySecretsFile) !== path.resolve(configuredSecretsFile)) {
  loadEnvFile(legacySecretsFile, { allowExternal: true });
}
for (const fileName of ENV_FILES) {
  loadEnvFile(path.join(PROJECT_ROOT, fileName));
}

const isProduction = env.APP_ENV === 'production' || env.NODE_ENV === 'production';

const accountSid = env.TWILIO_ACCOUNT_SID?.trim() || '';
const authToken = env.TWILIO_AUTH_TOKEN?.trim() || '';
const apiKeySid = env.TWILIO_API_KEY_SID?.trim() || '';
const apiKeySecret = env.TWILIO_API_KEY_SECRET?.trim() || '';
const verifyServiceSid = env.TWILIO_VERIFY_SERVICE_SID?.trim() || '';
const messagingServiceSid = env.TWILIO_MESSAGING_SERVICE_SID?.trim() || '';
const smsFrom = env.TWILIO_SMS_FROM?.trim() || '';
const whatsappFrom = env.TWILIO_WHATSAPP_FROM?.trim() || '';
const webhookSigningSecret = env.TWILIO_WEBHOOK_SIGNING_SECRET?.trim() || '';
const webhookPublicUrl = env.TWILIO_WEBHOOK_PUBLIC_URL?.trim() || '';
const devMode = (env.PHONE_OTP_DEV_MODE || '').trim().toLowerCase();
const hasApiKey = Boolean(apiKeySid && apiKeySecret);
const hasAccountToken = Boolean(authToken);
const hasDirectSmsSender = Boolean(messagingServiceSid || smsFrom);

function requireValue(name, value, pattern) {
  if (!value) throw new Error(name + ' is missing');
  if (pattern && !pattern.test(value)) throw new Error(name + ' has an invalid format');
}

function apiKeyAuthorization() {
  return 'Basic ' + Buffer.from(apiKeySid + ':' + apiKeySecret).toString('base64');
}

function accountAuthorization() {
  return 'Basic ' + Buffer.from(accountSid + ':' + authToken).toString('base64');
}

function isValidTwilioUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    const allowed = ['api.twilio.com', 'messaging.twilio.com', 'verify.twilio.com'];
    return allowed.includes(url.hostname);
  } catch {
    return false;
  }
}

async function twilioGet(url, authorization) {
  if (!isValidTwilioUrl(url)) throw new Error('Refusing an unexpected Twilio API URL.');
  const response = await fetch(url, {
    headers: { Authorization: authorization },
    signal: AbortSignal.timeout(12000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof payload.message === 'string' ? payload.message : 'Twilio request failed (' + response.status + ')';
    throw new Error(message + ' [HTTP ' + response.status + ']');
  }
  return payload;
}

const authMethodsUsed = new Set();

async function getWithPreferredAuth(url) {
  if (hasApiKey) {
    try {
      const payload = await twilioGet(url, apiKeyAuthorization());
      authMethodsUsed.add('Standard API Key');
      return { payload, method: 'Standard API Key' };
    } catch (error) {
      if (!String(error.message).includes('[HTTP 401]') && !String(error.message).includes('[HTTP 403]')) throw error;
      if (!hasAccountToken) throw error;
    }
  }
  if (hasAccountToken) {
    const payload = await twilioGet(url, accountAuthorization());
    authMethodsUsed.add('Account Auth Token');
    return { payload, method: 'Account Auth Token' };
  }
  throw new Error('No usable Twilio REST API authentication is configured.');
}

async function main() {
  requireValue('TWILIO_ACCOUNT_SID', accountSid, /^AC[a-f0-9]{32}$/i);
  if (!hasApiKey && !hasAccountToken) {
    throw new Error('Configure TWILIO_API_KEY_SID + TWILIO_API_KEY_SECRET, or TWILIO_AUTH_TOKEN.');
  }
  if (Boolean(apiKeySid) !== Boolean(apiKeySecret)) {
    throw new Error('TWILIO_API_KEY_SID and TWILIO_API_KEY_SECRET must be configured together.');
  }
  if (hasApiKey) {
    requireValue('TWILIO_API_KEY_SID', apiKeySid, /^SK[a-f0-9]{32}$/i);
    requireValue('TWILIO_API_KEY_SECRET', apiKeySecret);
  }
  if (hasAccountToken) {
    requireValue('TWILIO_AUTH_TOKEN', authToken, /^[a-f0-9]{32}$/i);
  }
  if (verifyServiceSid) requireValue('TWILIO_VERIFY_SERVICE_SID', verifyServiceSid, /^VA[a-f0-9]{32}$/i);
  if (messagingServiceSid) requireValue('TWILIO_MESSAGING_SERVICE_SID', messagingServiceSid, /^MG[a-f0-9]{32}$/i);
  if (!verifyServiceSid && !hasDirectSmsSender) {
    throw new Error('Configure TWILIO_VERIFY_SERVICE_SID or a direct SMS sender.');
  }
  if (smsFrom) requireValue('TWILIO_SMS_FROM', smsFrom, /^\+[1-9]\d{7,14}$/);
  if (whatsappFrom) requireValue('TWILIO_WHATSAPP_FROM', whatsappFrom, /^whatsapp:\+[1-9]\d{7,14}$/);

  if (webhookPublicUrl) {
    const parsed = new URL(webhookPublicUrl);
    if (parsed.protocol !== 'https:' || parsed.pathname !== '/functions/v1/webhooks/communications/webhooks/twilio' || parsed.search || parsed.hash) {
      throw new Error('TWILIO_WEBHOOK_PUBLIC_URL must be the canonical HTTPS Supabase Twilio callback URL.');
    }
    if (!hasAccountToken) {
      throw new Error('Twilio webhooks require TWILIO_AUTH_TOKEN for X-Twilio-Signature validation; an API Key cannot replace it.');
    }
  }
  if (webhookSigningSecret && (!hasAccountToken || webhookSigningSecret !== authToken)) {
    throw new Error('TWILIO_WEBHOOK_SIGNING_SECRET is a compatibility alias and must exactly match TWILIO_AUTH_TOKEN. It is not a separate Twilio credential.');
  }
  if (isProduction) {
    if (devMode !== 'false') throw new Error('PHONE_OTP_DEV_MODE must be explicitly set to false in production.');
    if (!hasApiKey) throw new Error('Production requires a Standard Twilio API Key pair.');
    if (!hasAccountToken) throw new Error('Production webhooks require TWILIO_AUTH_TOKEN for Twilio signature validation.');
    if (!verifyServiceSid) throw new Error('Production OTP must have TWILIO_VERIFY_SERVICE_SID configured.');
    if (!hasDirectSmsSender) throw new Error('Production SMS fallback requires TWILIO_MESSAGING_SERVICE_SID or TWILIO_SMS_FROM.');
    if (!webhookPublicUrl) throw new Error('Production requires TWILIO_WEBHOOK_PUBLIC_URL for delivery callbacks.');
  }

  let accountStatus = 'not checked (API Key cannot inspect Account resource)';
  if (hasAccountToken) {
    const account = await twilioGet(
      'https://api.twilio.com/2010-04-01/Accounts/' + accountSid + '.json',
      accountAuthorization(),
    );
    if (String(account.status).toLowerCase() !== 'active') {
      throw new Error('Twilio account is not active: ' + String(account.status || 'unknown'));
    }
    accountStatus = String(account.status);
  }

  const verifiedServices = [];
  if (verifyServiceSid) {
    const result = await getWithPreferredAuth('https://verify.twilio.com/v2/Services/' + verifyServiceSid);
    if (result.payload.sid !== verifyServiceSid) throw new Error('Verify service SID does not match the requested service.');
    verifiedServices.push('Verify (' + result.method + ')');
  }
  if (messagingServiceSid) {
    const result = await getWithPreferredAuth('https://messaging.twilio.com/v1/Services/' + messagingServiceSid);
    if (result.payload.sid !== messagingServiceSid) throw new Error('Messaging service SID does not match the requested service.');
    verifiedServices.push('Messaging (' + result.method + ')');
  }
  if (smsFrom) {
    const result = await getWithPreferredAuth(
      'https://api.twilio.com/2010-04-01/Accounts/' + accountSid +
      '/IncomingPhoneNumbers.json?PhoneNumber=' + encodeURIComponent(smsFrom) + '&PageSize=1',
    );
    const number = result.payload.incoming_phone_numbers?.[0];
    if (!number || number.phone_number !== smsFrom || !number.capabilities?.sms) {
      throw new Error('TWILIO_SMS_FROM is not an SMS-capable number on the configured Twilio account.');
    }
  }

  console.log('Twilio configuration verified. No credentials were printed.');
  console.log('Account status: ' + accountStatus);
  console.log('REST authentication used for service reads: ' + ([...authMethodsUsed].join(', ') || 'none'));
  console.log('Services verified: ' + (verifiedServices.join(', ') || 'none'));
  console.log('SMS fallback: ' + (messagingServiceSid ? 'Messaging Service' : smsFrom ? 'direct SMS sender' : 'not configured'));
  console.log('WhatsApp sender: ' + (whatsappFrom ? 'configured (sender ownership not tested)' : 'not configured'));
  console.log('Twilio webhook: ' + (webhookPublicUrl ? 'canonical URL configured; signature uses Account Auth Token' : 'not configured'));
  console.log('Development OTP mode: ' + devMode);
}

main().catch((error) => {
  console.error('Twilio verification failed: ' + (error instanceof Error ? error.message : String(error)));
  process.exit(1);
});
