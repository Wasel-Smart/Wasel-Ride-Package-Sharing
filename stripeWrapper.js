/**
 * Minimal Stripe wrapper that uses only the built‑in https module.
 * Loads the secret key from a .env file (via a tiny manual parser).
 *
 * Usage (Node):
 *   const stripe = require('./stripeWrapper');
 *
 *   // Example – create a $5.00 USD PaymentIntent
 *   stripe.createPaymentIntent(500, 'usd')
 *     .then(pi => console.log('PI ID:', pi.id))
 *     .catch(console.error);
 */

/**
 * Very small .env parser – reads lines like KEY=VALUE
 * (no quoting, no comments) and returns an object.
 */
function loadEnv(filePath) {
  const fs = require('fs');
  const env = {};
  if (!fs.existsSync(filePath)) return env;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx);
    const value = trimmed.slice(eqIdx + 1);
    env[key] = value;
  }
  return env;
}

// Load the secret key (expects .env in the project root)
const env = loadEnv(`${__dirname}/.env`);
const SECRET_KEY = env.STRIPE_API_KEY;

if (!SECRET_KEY) {
  console.error('❌ STRIPE_API_KEY not found in .env');
  process.exit(1);
}

// Helper to perform an HTTPS request and return a Promise with parsed JSON
function httpsRequest({ method, path, data = null, params = {} }) {
  const https = require('https');
  const querystring = require('querystring');

  const query = Object.keys(params).length
    ? '?' + querystring.stringify(params)
    : '';

  const options = {
    hostname: 'api.stripe.com',
    path: `/v1${path}${query}`,
    method,
    auth: `${SECRET_KEY}:`,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  };

  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (raw += chunk));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(raw);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            reject(new Error(`Stripe error ${res.statusCode}: ${parsed.error?.message || raw}`));
          }
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);

    if (data) {
      const body = querystring.stringify(data);
      req.write(body);
    }
    req.end();
  });
}

/**
 * Create a PaymentIntent
 * @param {number} amount – amount in the smallest currency unit (e.g., cents)
 * @param {string} currency – e.g., 'usd'
 * @param {object} [options] – any extra Stripe fields (e.g., `payment_method_types: ['card']`)
 * @returns {Promise<object>}
 */
function createPaymentIntent(amount, currency, options = {}) {
  const data = {
    amount: amount.toString(),
    currency,
    ...options,
  };
  return httpsRequest({
    method: 'POST',
    path: '/payment_intents',
    data,
  });
}

/**
 * Retrieve a Charge by its ID
 * @param {string} chargeId
 * @returns {Promise<object>}
 */
function retrieveCharge(chargeId) {
  return httpsRequest({
    method: 'GET',
    path: `/charges/${chargeId}`,
  });
}

/**
 * List Customers – supports pagination via `limit` and `starting_after`
 * @param {object} [params] – e.g., { limit: 5 }
 * @returns {Promise<object>} – Stripe’s list object `{ data: [...], has_more: bool, ... }`
 */
function listCustomers(params = {}) {
  return httpsRequest({
    method: 'GET',
    path: '/customers',
    params,
  });
}

// Export the helpers (and the raw request helper for any extra calls)
module.exports = {
  createPaymentIntent,
  retrieveCharge,
  listCustomers,
  _request: httpsRequest,
};
