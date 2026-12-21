/** Build a Zalo personal-profile link from a Vietnamese contact number. */
export function zaloContactUrl(phone: unknown): string | null {
  if (typeof phone !== "string" || !/^[+\d\s().-]+$/.test(phone.trim())) return null;
  let number = phone.trim().replace(/[\s().-]/g, "");
  if (number.startsWith("+84")) number = "0" + number.slice(3);
  else if (number.startsWith("0084")) number = "0" + number.slice(4);
  else if (number.startsWith("84")) number = "0" + number.slice(2);
  if (!/^0[1-9]\d{8,9}$/.test(number)) return null;
  return "https://zalo.me/" + number;
}
