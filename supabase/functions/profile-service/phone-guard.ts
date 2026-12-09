/** Phone changes must be confirmed through the shared Trust Center OTP flow. */
export function requestsUnverifiedPhoneChange(
  body: Record<string, unknown>,
  currentPhone: string | null | undefined,
): boolean {
  const current = String(currentPhone ?? '').trim();
  return ['phone_number', 'phone'].some((key) => {
    if (!Object.prototype.hasOwnProperty.call(body, key)) return false;
    const value = body[key];
    if (value === null) return current !== '';
    if (typeof value !== 'string') return true;
    return value.trim() !== current;
  });
}
