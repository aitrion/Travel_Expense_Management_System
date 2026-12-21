const COMMON_CURRENCY_CODES = [
  "AED",
  "AUD",
  "CAD",
  "EUR",
  "GBP",
  "INR",
  "JPY",
  "SAR",
  "SGD",
  "USD",
];

export function getSupportedCurrencyCodes(): string[] {
  const codes =
    typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("currency")
      : COMMON_CURRENCY_CODES;

  return Array.from(new Set([...codes, ...COMMON_CURRENCY_CODES])).sort();
}

export function isSupportedCurrency(value: string): boolean {
  return getSupportedCurrencyCodes().includes(value);
}

export function getCurrencyLabel(code: string): string {
  const name = new Intl.DisplayNames(["en"], { type: "currency" }).of(code);
  const symbol = new Intl.NumberFormat("en", {
    style: "currency",
    currency: code,
  })
    .formatToParts(0)
    .find((part) => part.type === "currency")?.value;

  return `${code} – ${name ?? code}${symbol ? ` – ${symbol}` : ""}`;
}
