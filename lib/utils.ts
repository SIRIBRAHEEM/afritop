export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/**
 * Generate an unguessable order id like "AT-7K2F9MZQ4X8P1W3N".
 *
 * Order ids act as bearer references (the receipt page and
 * GET /api/orders/[id] work without a session), so they must not be
 * predictable. The old timestamp + Math.random() shape gave only a few
 * random characters next to a roughly-known timestamp, which made
 * enumeration practical. 16 chars from a 32-symbol alphabet drawn from
 * Web Crypto gives about 80 bits of entropy. Web Crypto is used instead
 * of node:crypto because this module is also imported by client code.
 */
const UID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function uid(prefix: string): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let rand = "";
  for (const b of bytes) rand += UID_ALPHABET[b % UID_ALPHABET.length];
  return `${prefix}-${rand}`;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Normalize local input to the digits after the country prefix: strips the
 * country code if the user typed it ("+234…" / "234…") and drops the trunk
 * zero from local formats ("0801 234 5678" -> "8012345678").
 */
function cleanDigits(prefix: string, digits: string): string {
  let clean = digits.replace(/\D/g, "");
  const cc = prefix.replace(/\D/g, ""); // e.g. "234"
  if (cc && clean.startsWith(cc)) clean = clean.slice(cc.length);
  if (clean.startsWith("0")) clean = clean.slice(1);
  return clean;
}

/** Normalize a phone number to international format for a given country. */
export function normalizePhone(prefix: string, digits: string): string {
  return `${prefix}${cleanDigits(prefix, digits)}`;
}

export function isValidPhone(prefix: string, digits: string, expectedDigits: number): boolean {
  const clean = cleanDigits(prefix, digits);
  return clean.length === expectedDigits && /^[0-9]+$/.test(clean);
}

export function isValidMeter(digits: string): boolean {
  const clean = digits.replace(/\D/g, "");
  return clean.length >= 6 && clean.length <= 20;
}

/** Normalize a meter number: digits only, never phone-prefix munging. */
export function normalizeMeter(digits: string): string {
  return digits.replace(/\D/g, "");
}

/**
 * Normalize a recipient for storage/vending. Phones get the international
 * phone format; meter numbers are digits only. Running a meter through
 * normalizePhone prepends the dialing prefix and strips a leading zero,
 * which corrupts the meter number the vendor is asked to credit.
 */
export function normalizeRecipient(service: string, prefix: string, recipient: string): string {
  return service === "electricity" ? normalizeMeter(recipient) : normalizePhone(prefix, recipient);
}

/** Shorten an Ethereum-style address for display: 0x1234…abcd */
export function shortenAddress(address: string, chars = 4): string {
  if (!address || address.length < 10) return address;
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`;
}
