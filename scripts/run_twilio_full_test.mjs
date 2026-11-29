#!/usr/bin/env node
/**
 * Manual end-to-end Supabase Phone Auth / Twilio SMS verification test.
 *
 * Run from a trusted terminal with:
 *   WASEL_OTP_TEST_PHONE=+9627XXXXXXXX node scripts/run_twilio_full_test.mjs
 *
 * Required: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, WASEL_OTP_TEST_PHONE.
 * Optional: WASEL_OTP_EXPIRED_CODE (an OTP that has already expired).
 *
 * The operator enters SMS codes interactively. No OTP, phone number, session
 * token, or provider secret is printed. Use a phone number you control.
 * This test sends real SMS and must not run automatically in CI.
 */
import { createClient } from '@supabase/supabase-js';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

const supabaseUrl = process.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY?.trim();
const testPhone = process.env.WASEL_OTP_TEST_PHONE?.trim();
const expiredCodeFromEnv = process.env.WASEL_OTP_EXPIRED_CODE?.trim();

function requireValue(name, value) {
  if (!value) throw new Error(`${name} is required`);
}

function validOtp(value) {
  return /^\d{6}$/.test(value);
}

function differentOtp(code) {
  const first = String((Number(code[0]) + 1) % 10);
  return first + code.slice(1);
}

requireValue('VITE_SUPABASE_URL', supabaseUrl);
requireValue('VITE_SUPABASE_ANON_KEY', supabaseAnonKey);
requireValue('WASEL_OTP_TEST_PHONE', testPhone);
if (!/^\+[1-9]\d{7,14}$/.test(testPhone)) {
  throw new Error('WASEL_OTP_TEST_PHONE must be a valid E.164 phone number');
}

const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const rl = createInterface({ input: stdin, output: stdout });

async function requestOtp() {
  const { error } = await supabase.auth.signInWithOtp({ phone: testPhone });
  if (error) throw new Error('OTP send failed; inspect Supabase Auth and Twilio delivery logs');
}

async function verifyOtp(token) {
  return supabase.auth.verifyOtp({ phone: testPhone, token, type: 'sms' });
}

async function expectRejected(token, label) {
  const { data, error } = await verifyOtp(token);
  if (data.session) await supabase.auth.signOut();
  if (!error) throw new Error(`${label} was accepted; verification must reject it`);
}

async function main() {
  try {
    console.log('1/5 Requesting an SMS OTP…');
    await requestOtp();

    const correctCode = (await rl.question('Enter the OTP received by SMS: ')).trim();
    if (!validOtp(correctCode)) throw new Error('The entered OTP must contain exactly six digits');

    console.log('2/5 Checking that an incorrect OTP is rejected…');
    await expectRejected(differentOtp(correctCode), 'Incorrect OTP');

    console.log('3/5 Checking that the correct OTP creates an authenticated session…');
    const { data, error } = await verifyOtp(correctCode);
    if (error || !data.session || !data.user) {
      throw new Error('Correct OTP did not create a valid authenticated session');
    }
    await supabase.auth.signOut();

    console.log('4/5 Checking that a consumed OTP cannot be reused…');
    await expectRejected(correctCode, 'Reused OTP');

    console.log('5/5 Checking that an expired OTP is rejected…');
    const expiredCode = expiredCodeFromEnv ||
      (await rl.question('Enter a previously issued OTP that has already expired: ')).trim();
    if (!validOtp(expiredCode)) throw new Error('The expired OTP must contain exactly six digits');
    await expectRejected(expiredCode, 'Expired OTP');

    console.log('PASS: SMS send, invalid-code rejection, successful sign-in, OTP single-use, and expired-code rejection.');
  } finally {
    await supabase.auth.signOut().catch(() => undefined);
    rl.close();
  }
}

main().catch((error) => {
  console.error(`FAIL: ${error instanceof Error ? error.message : 'OTP verification test failed'}`);
  process.exitCode = 1;
});
