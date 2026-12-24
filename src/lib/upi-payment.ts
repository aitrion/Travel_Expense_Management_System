export function createUpiPaymentUri(
  upiId: string,
  name: string,
  amountPaise?: number,
): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: name,
  });

  if (amountPaise && Number.isSafeInteger(amountPaise) && amountPaise > 0) {
    params.set("am", (amountPaise / 100).toFixed(2));
    params.set("cu", "INR");
  }

  return `upi://pay?${params.toString()}`;
}
