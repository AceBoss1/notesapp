// Large amounts (owner, 22 Dec 2026: the money ledger refused a real ₦130,000,000 as "an extra zero", with no way past it). An amount over
// the usual size is never refused any more: the page shows it in figures and in words and asks once, "Is this amount right?"
// (components/AskLargeAmount.tsx), then sends the amounts that were agreed to as `confirmLarge` (whole kobo). The server saves a large amount only
// when it is in that list, so a typing slip can't get in from an old tab or straight through the API. Pure and client-safe.
//
// These are typing-slip guards on records people keep. The limits on money that really moves (gifts, top-ups, tickets, store prices,
// withdrawals) are business rules and stay where they are.
export const LARGE_STAFF_KOBO = 100_000_000 * 100; // the staff ledger, expenses due and monthly pay: over ₦100 million asks
export const LARGE_HOURLY_KOBO = 100_000 * 100; // an hourly rate for staff: over ₦100,000 asks
export const LARGE_ORG_KOBO = 1_000_000_000 * 100; // organisations' payroll and Business books: over ₦1 billion asks
export const MAX_RECORD_KOBO = 1_000_000_000_000 * 100; // ₦1 trillion: the most one record can hold, so totals stay exact

export type LargeAmount = { label: string; kobo: number };
export const figures = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export const agreedTo = (kobo: number, confirmed: unknown) => Array.isArray(confirmed) && confirmed.some((k) => k === kobo);

// Why an amount can't be saved as it stands, or null when it can: over the most a record holds, or large and not agreed to yet.
export function tooMuch(kobo: number): string | null {
  return kobo > MAX_RECORD_KOBO ? `${figures(kobo)} is more than one entry can hold (${figures(MAX_RECORD_KOBO)}). Check for extra zeros, or split it into smaller entries.` : null;
}
export function largeProblem(kobo: number, over: number, confirmed: unknown): string | null {
  const max = tooMuch(kobo);
  if (max) return max;
  if (kobo <= over || agreedTo(kobo, confirmed)) return null;
  return `${figures(kobo)} is a large amount, so it needs a yes from you first. Reload the page and save it again to be asked.`;
}

// 130,000,000 → "One hundred and thirty million naira": an extra zero is easy to miss in figures and hard to miss in words.
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const UNITS: [number, string][] = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"]];
const under1000 = (n: number): string =>
  n < 20 ? ONES[n] : n < 100 ? `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ""}` : `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${under1000(n % 100)}` : ""}`;
function numberWords(n: number): string {
  if (n === 0) return ONES[0];
  const parts: string[] = [];
  let left = n;
  for (const [unit, word] of UNITS) if (left >= unit) { parts.push(`${under1000(Math.floor(left / unit))} ${word}`); left %= unit; }
  if (!left) return parts.join(", ");
  // "one million and five", "one million, two hundred"
  return parts.length ? `${parts.join(", ")}${left < 100 ? " and " : ", "}${under1000(left)}` : under1000(left);
}
export function amountInWords(kobo: number): string {
  const whole = Math.floor(kobo / 100), part = Math.round(kobo % 100);
  const s = `${numberWords(whole)} naira${part ? `, ${numberWords(part)} kobo` : ""}`;
  return s[0].toUpperCase() + s.slice(1);
}

// The size class for a total on a card, so a long amount stays on one line instead of breaking inside its zeros. `wide` is for the one big
// number across a phone. (Class names written out in full: Tailwind reads them from the pages that already use them.)
export function moneySize(text: string, wide = false): string {
  const n = text.length;
  if (wide) return n <= 11 ? "text-5xl" : n <= 15 ? "text-3xl" : "text-2xl";
  return n <= 10 ? "text-2xl" : n <= 12 ? "text-lg" : n <= 14 ? "text-base" : "text-sm";
}
