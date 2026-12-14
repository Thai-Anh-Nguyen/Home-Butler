/** 2797000 → "2,797,000đ". Pure. */
export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("en-US")}đ`;
}
