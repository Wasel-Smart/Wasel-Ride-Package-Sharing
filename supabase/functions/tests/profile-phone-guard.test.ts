import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { requestsUnverifiedPhoneChange } from '../profile-service/phone-guard.ts';

Deno.test('profile phone guard rejects a new number through direct profile writes', () => {
  assertEquals(requestsUnverifiedPhoneChange({ phone_number: '+962791234567' }, '+962790000000'), true);
  assertEquals(requestsUnverifiedPhoneChange({ phone: '+962791234567' }, '+962790000000'), true);
});

Deno.test('profile phone guard permits unchanged phone values and unrelated edits', () => {
  assertEquals(requestsUnverifiedPhoneChange({ phone_number: '+962790000000' }, '+962790000000'), false);
  assertEquals(requestsUnverifiedPhoneChange({ full_name: 'Laith' }, '+962790000000'), false);
  assertEquals(requestsUnverifiedPhoneChange({ phone_number: null }, null), false);
});

Deno.test('profile phone guard rejects clearing an existing number through a profile patch', () => {
  assertEquals(requestsUnverifiedPhoneChange({ phone_number: '' }, '+962790000000'), true);
  assertEquals(requestsUnverifiedPhoneChange({ phone_number: null }, '+962790000000'), true);
  assertEquals(requestsUnverifiedPhoneChange({ phone: null }, '+962790000000'), true);
});
