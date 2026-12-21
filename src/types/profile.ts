export type PaymentVisibility =
  | "private"
  | "trip_members"
  | "receiving_only";

export const UPI_ID_PATTERN =
  /^(?=.{3,320}$)[A-Za-z0-9](?:[A-Za-z0-9_-]|\.(?=[A-Za-z0-9_-])){0,255}@[A-Za-z0-9]{1,64}(?:[.-][A-Za-z0-9]{1,63})*$/;

export interface ProfileData {
  name: string;
  email: string;
  isEmailVerified: boolean;
  mobileNumber: string | null;
  isPhoneVerified: boolean;
  avatar: string | null;
  upiId: string | null;
  paymentVisibility: PaymentVisibility;
}

export interface ProfilePaymentData {
  paymentUri: string | null;
  qrCodeDataUrl: string | null;
}
