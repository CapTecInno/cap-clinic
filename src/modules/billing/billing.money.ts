const pattern = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/;
export function cents(value: string): bigint {
  const match = pattern.exec(value);
  if (!match) throw new Error("The billing service returned an invalid monetary amount.");
  return BigInt(match[1]) * 100n + BigInt((match[2] || "").padEnd(2, "0"));
}
export function decimal(value: bigint): string {
  return `${value / 100n}.${(value % 100n).toString().padStart(2, "0")}`;
}
export function money(value: string | bigint, currency = "LKR"): string {
  const amount = typeof value === "bigint" ? value : cents(value);
  return `${currency} ${new Intl.NumberFormat("en-LK").format(amount / 100n)}.${(amount % 100n).toString().padStart(2, "0")}`;
}
