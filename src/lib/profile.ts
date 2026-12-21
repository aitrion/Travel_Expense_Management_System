import "server-only";

import QRCode from "qrcode";
import type { User } from "@/models/User";
import {
  UPI_ID_PATTERN,
  type ProfileData,
  type ProfilePaymentData,
} from "@/types/profile";

export { UPI_ID_PATTERN };

function getSafeAvatarUrl(avatar: string | undefined): string | null {
  if (!avatar || avatar.length > 2048) {
    return null;
  }

  try {
    const url = new URL(avatar);
    if (url.protocol !== "https:" || url.username || url.password) {
      return null;
    }

    return url.toString();
  } catch {
    return null;
  }
}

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

export async function serializeProfile(
  user: User,
): Promise<{ profile: ProfileData; payment: ProfilePaymentData }> {
  const upiId =
    user.upiId && UPI_ID_PATTERN.test(user.upiId) ? user.upiId : null;
  const profile: ProfileData = {
    name: user.name,
    email: user.email,
    isEmailVerified: user.isEmailVerified ?? false,
    mobileNumber: user.mobileNumber ?? null,
    isPhoneVerified: user.isPhoneVerified ?? false,
    avatar: getSafeAvatarUrl(user.avatar),
    upiId,
    paymentVisibility: user.paymentVisibility ?? "receiving_only",
  };

  const paymentUri = upiId
    ? createUpiPaymentUri(upiId, profile.name)
    : null;
  const qrCodeDataUrl = paymentUri
    ? await QRCode.toDataURL(paymentUri, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 240,
      })
    : null;

  return {
    profile,
    payment: {
      paymentUri,
      qrCodeDataUrl,
    },
  };
}
