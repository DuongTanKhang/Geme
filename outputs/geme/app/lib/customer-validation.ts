export function normalizeVietnamesePhone(value: string): string | null {
  const input = value.trim();
  if (!input || !/^\+?[0-9\s().-]+$/.test(input)) return null;

  const hasPlus = input.startsWith("+");
  let digits = input.replace(/\D/g, "");
  if (digits.startsWith("0084")) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith("84")) {
    if (hasPlus || digits.length === 11) digits = `0${digits.slice(2)}`;
  }

  return /^0(?:[35789]\d{8}|2\d{8,9})$/.test(digits) ? digits : null;
}

export function isValidEmailAddress(value: string): boolean {
  const email = value.trim();
  return email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
