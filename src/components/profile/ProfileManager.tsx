"use client";

import Image from "next/image";
import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
} from "libphonenumber-js/max";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { CountryCode } from "libphonenumber-js";
import CountryPhoneInput from "@/components/profile/CountryPhoneInput";
import { UPI_ID_PATTERN } from "@/types/profile";
import type {
  ProfileData,
  ProfilePaymentData,
} from "@/types/profile";

const MAX_AVATAR_SIZE = 5 * 1024 * 1024;
const AVATAR_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

type ProfileResponse = {
  profile: ProfileData;
  payment: ProfilePaymentData;
  warning?: string;
};

type ApiResponse = Partial<ProfileResponse> & {
  error?: string;
};

function getPhoneEditorValues(mobileNumber: string | null): {
  country: CountryCode;
  nationalNumber: string;
} {
  if (!mobileNumber) {
    return { country: "IN", nationalNumber: "" };
  }

  const parsed = parsePhoneNumberFromString(mobileNumber, {
    extract: false,
  });
  const country =
    parsed?.country ??
    getCountries().find(
      (candidate) =>
        parsed && getCountryCallingCode(candidate) === parsed.countryCallingCode,
    ) ??
    "IN";

  return {
    country,
    nationalNumber: parsed?.nationalNumber ?? mobileNumber,
  };
}

function getE164PhoneNumber(
  nationalNumber: string,
  country: CountryCode,
): { value: string | null; error?: string } {
  const input = nationalNumber.trim();
  if (!input) {
    return { value: null };
  }

  const phoneNumber = parsePhoneNumberFromString(input, {
    defaultCountry: country,
    extract: false,
  });
  const phoneType = phoneNumber?.getType();
  if (
    !phoneNumber?.isValid() ||
    (phoneType && phoneType !== "MOBILE" && phoneType !== "FIXED_LINE_OR_MOBILE")
  ) {
    return {
      value: null,
      error: "Enter a valid mobile number for the selected country.",
    };
  }

  return { value: phoneNumber.number };
}

function saveProfile(
  updates: Record<string, unknown>,
  avatarAction: "keep" | "remove" | "upload",
  file: File | null,
  onProgress: (progress: number) => void,
): Promise<ApiResponse> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const form = new FormData();
    form.set("profile", JSON.stringify(updates));
    form.set("avatarAction", avatarAction);
    if (file) {
      form.set("avatar", file);
    }

    request.open("PATCH", "/api/profile");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    request.onerror = () =>
      reject(new Error("We could not upload your photo. Check your connection."));
    request.onabort = () => reject(new Error("The photo upload was cancelled."));
    request.onload = () => {
      let result: ApiResponse;
      try {
        result = JSON.parse(request.responseText) as ApiResponse;
      } catch {
        reject(new Error("The photo upload returned an invalid response."));
        return;
      }

      if (request.status < 200 || request.status >= 300) {
        reject(new Error(result.error ?? "We could not save your profile."));
        return;
      }
      resolve(result);
    };
    request.send(form);
  });
}

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

function safeAvatarStyle(avatar: string | null): CSSProperties | undefined {
  if (!avatar) {
    return undefined;
  }

  try {
    const url = new URL(avatar);
    if (url.protocol !== "https:" || url.username || url.password) {
      return undefined;
    }

    return { backgroundImage: `url("${url.toString()}")` };
  } catch {
    return undefined;
  }
}

function ProfileAvatar({
  name,
  avatar,
  large = false,
}: {
  name: string;
  avatar: string | null;
  large?: boolean;
}) {
  const avatarStyle = safeAvatarStyle(avatar);

  return (
    <div
      role="img"
      aria-label={avatar ? `${name}'s profile photo` : `${name}'s initials`}
      className={`flex shrink-0 items-center justify-center rounded-full bg-indigo-100 bg-cover bg-center font-semibold text-indigo-800 ${
        large
          ? "h-52 w-52 text-5xl sm:h-72 sm:w-72 sm:text-6xl"
          : "h-20 w-20 text-xl"
      }`}
      style={avatarStyle}
    >
      {!avatarStyle && getInitials(name)}
    </div>
  );
}

export default function ProfileManager() {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [payment, setPayment] = useState<ProfilePaymentData | null>(null);
  const [draft, setDraft] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmRemoveUpi, setConfirmRemoveUpi] = useState(false);
  const [upiRemovalConfirmed, setUpiRemovalConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [phoneCountry, setPhoneCountry] = useState<CountryCode>("IN");
  const [phoneNationalNumber, setPhoneNationalNumber] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarRemovalPending, setAvatarRemovalPending] = useState(false);
  const [avatarProgress, setAvatarProgress] = useState(0);
  const [photoPreviewOpen, setPhotoPreviewOpen] = useState(false);
  const avatarPreviewRef = useRef<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        const response = await fetch("/api/profile", { cache: "no-store" });
        const result = (await response.json()) as ApiResponse;

        if (!response.ok || !result.profile || !result.payment) {
          throw new Error(result.error ?? "We could not load your profile.");
        }

        if (active) {
          setProfile(result.profile);
          setPayment(result.payment);
          setDraft(result.profile);
          const phone = getPhoneEditorValues(result.profile.mobileNumber);
          setPhoneCountry(phone.country);
          setPhoneNationalNumber(phone.nationalNumber);
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "We could not load your profile.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadProfile();
    return () => {
      active = false;
    };
  }, []);

  useEffect(
    () => () => {
      if (avatarPreviewRef.current) {
        URL.revokeObjectURL(avatarPreviewRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!photoPreviewOpen) {
      return;
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPhotoPreviewOpen(false);
      }
    }

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [photoPreviewOpen]);

  function selectAvatar(file: File | null) {
    if (avatarPreviewRef.current) {
      URL.revokeObjectURL(avatarPreviewRef.current);
    }

    const preview = file ? URL.createObjectURL(file) : null;
    avatarPreviewRef.current = preview;
    setAvatarFile(file);
    setAvatarPreview(preview);
    setAvatarProgress(0);
    setAvatarRemovalPending(false);
    if (!file && avatarInputRef.current) {
      avatarInputRef.current.value = "";
    }
  }

  function updateDraft<Key extends keyof ProfileData>(
    key: Key,
    value: ProfileData[Key],
  ) {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  }

  function cancelChanges() {
    setDraft(profile);
    setEditing(false);
    setConfirmRemoveUpi(false);
    setUpiRemovalConfirmed(false);
    setPhoneInputFromProfile(profile?.mobileNumber ?? null);
    selectAvatar(null);
    setAvatarRemovalPending(false);
    setError("");
    setSuccess("");
  }

  function setPhoneInputFromProfile(mobileNumber: string | null) {
    const phone = getPhoneEditorValues(mobileNumber);
    setPhoneCountry(phone.country);
    setPhoneNationalNumber(phone.nationalNumber);
  }

  async function saveChanges() {
    if (!draft) {
      return;
    }
    if (profile?.upiId && !draft.upiId?.trim() && !upiRemovalConfirmed) {
      setConfirmRemoveUpi(true);
      setError("Confirm removal of your UPI ID before saving.");
      return;
    }

    if (draft.upiId?.trim() && !UPI_ID_PATTERN.test(draft.upiId.trim())) {
      setError("Enter a valid UPI ID.");
      return;
    }

    const savedPhoneInput = getPhoneEditorValues(profile?.mobileNumber ?? null);
    const phoneInputChanged =
      phoneCountry !== savedPhoneInput.country ||
      phoneNationalNumber !== savedPhoneInput.nationalNumber;
    const phone = phoneInputChanged
      ? getE164PhoneNumber(phoneNationalNumber, phoneCountry)
      : { value: profile?.mobileNumber ?? null };
    if (phone.error) {
      setError(phone.error);
      return;
    }

    setSaving(true);
    setAvatarProgress(0);
    setError("");
    setSuccess("");

    try {
      const updates: Record<string, unknown> = {
        name: draft.name,
        upiId: draft.upiId?.trim() || null,
        paymentVisibility: draft.paymentVisibility,
      };
      if (phone.value !== (profile?.mobileNumber ?? null)) {
        updates.mobileNumber = phone.value;
      }

      const avatarAction = avatarRemovalPending
        ? "remove"
        : avatarFile
          ? "upload"
          : "keep";
      const result = await saveProfile(
        updates,
        avatarAction,
        avatarFile,
        setAvatarProgress,
      );

      if (!result.profile || !result.payment) {
        setError(result.error ?? "We could not save your profile.");
        return;
      }

      setProfile(result.profile);
      setPayment(result.payment);
      setDraft(result.profile);
      setPhoneInputFromProfile(result.profile.mobileNumber);
      setEditing(false);
      setConfirmRemoveUpi(false);
      setUpiRemovalConfirmed(false);
      selectAvatar(null);
      setAvatarRemovalPending(false);
      setSuccess(result.warning ?? "Your profile has been saved.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "We could not update your profile right now. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function copyValue(value: string | null | undefined, label: string) {
    if (!value?.trim()) {
      setError(`${label} is not available to copy.`);
      return;
    }

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(value);
      setCopyStatus("Copied successfully!");
      setError("");
      window.setTimeout(() => setCopyStatus(""), 2000);
    } catch {
      setCopyStatus("");
      setError(`Could not copy ${label.toLowerCase()}. Check clipboard permissions.`);
    }
  }

  function downloadQrCode() {
    if (!payment?.qrCodeDataUrl) {
      setError("A QR code is not available for the saved UPI ID.");
      return;
    }

    const download = document.createElement("a");
    download.href = payment.qrCodeDataUrl;
    download.download = "upi-payment-qr.png";
    download.click();
  }

  if (loading) {
    return (
      <div role="status" className="mx-auto max-w-5xl px-4 py-12 text-slate-600">
        Loading your profile...
      </div>
    );
  }

  if (!profile || !draft) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12">
        <p role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-700">
          {error || "Your profile could not be loaded."}
        </p>
      </div>
    );
  }

  const visibleProfile = editing ? draft : profile;
  const visibleAvatar =
    avatarPreview ?? (avatarRemovalPending ? null : visibleProfile.avatar);
  const savedPhoneInput = getPhoneEditorValues(profile.mobileNumber);
  const phoneInputChanged =
    phoneCountry !== savedPhoneInput.country ||
    phoneNationalNumber !== savedPhoneInput.nationalNumber;
  const phonePreview = phoneInputChanged
    ? getE164PhoneNumber(phoneNationalNumber, phoneCountry)
    : { value: profile.mobileNumber ?? null };
  const accountPaymentVisibilityLabel =
    profile.paymentVisibility === "private"
      ? "Private"
      : profile.paymentVisibility === "trip_members"
        ? "Trip Members"
        : "Receiving Only";

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <a href="/dashboard" className="text-sm font-semibold text-indigo-700">
            Back to dashboard
          </a>
          <div className="flex items-center gap-2">
            {editing ? (
              <>
                <button
                  type="button"
                  onClick={cancelChanges}
                  disabled={saving}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveChanges}
                  disabled={saving}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {saving ? "Saving..." : "Save changes"}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setSuccess("");
                  setEditing(true);
                }}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Edit profile
              </button>
            )}
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-col justify-between gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex shrink-0 flex-col items-center gap-2 sm:items-start">
              <button
                type="button"
                onClick={() => setPhotoPreviewOpen(true)}
                aria-label={`View ${visibleProfile.name}'s profile photo`}
                className="rounded-full outline-none focus-visible:ring-4 focus-visible:ring-indigo-300"
              >
                <ProfileAvatar
                  name={visibleProfile.name}
                  avatar={visibleAvatar}
                />
              </button>
              <input
                ref={avatarInputRef}
                id="profile-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={!editing || saving}
                aria-label="Select a profile photo"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  if (!file) {
                    return;
                  }
                  if (!AVATAR_TYPES.has(file.type)) {
                    setError("Choose a JPG, PNG, or WebP image.");
                    event.target.value = "";
                    return;
                  }
                  if (file.size === 0) {
                    setError("Choose a non-empty image file.");
                    event.target.value = "";
                    return;
                  }
                  if (file.size > MAX_AVATAR_SIZE) {
                    setError("Choose an image that is 5 MB or smaller.");
                    event.target.value = "";
                    return;
                  }
                  setError("");
                  selectAvatar(file);
                }}
                className="sr-only"
              />
              {editing && (
                <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                  <label
                    htmlFor="profile-photo"
                    role="button"
                    tabIndex={saving ? -1 : 0}
                    aria-disabled={saving}
                    onKeyDown={(event) => {
                      if (
                        !saving &&
                        (event.key === "Enter" || event.key === " ")
                      ) {
                        event.preventDefault();
                        avatarInputRef.current?.click();
                      }
                    }}
                    className={`rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 ${
                      saving
                        ? "cursor-not-allowed opacity-60"
                        : "cursor-pointer hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-200"
                    }`}
                  >
                    Change Photo
                  </label>
                  {profile.avatar && !avatarRemovalPending && !avatarFile && (
                    <button
                      type="button"
                      onClick={() => {
                        selectAvatar(null);
                        setAvatarRemovalPending(true);
                      }}
                      disabled={saving}
                      className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                    >
                      Remove Photo
                    </button>
                  )}
                </div>
              )}
              {editing && (
                <p className="text-center text-xs text-slate-500 sm:text-left">
                  JPG, PNG, or WebP; maximum file size 5 MB.
                </p>
              )}
              {avatarFile && editing && (
                <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                  <p className="text-xs text-indigo-700">
                    Photo selected. Save changes to apply it.
                  </p>
                  <button
                    type="button"
                    onClick={() => selectAvatar(null)}
                    disabled={saving}
                    className="text-xs font-semibold text-slate-700 underline hover:text-slate-900 disabled:opacity-60"
                  >
                    Discard
                  </button>
                </div>
              )}
              {avatarRemovalPending && editing && (
                <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                  <p className="text-xs text-amber-800">
                    Photo will be removed when you save.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAvatarRemovalPending(false)}
                    disabled={saving}
                    className="text-xs font-semibold text-slate-700 underline hover:text-slate-900 disabled:opacity-60"
                  >
                    Keep current photo
                  </button>
                </div>
              )}
              {saving && avatarFile && (
                <div className="w-full max-w-48">
                  <div
                    role="progressbar"
                    aria-label="Profile photo upload progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={avatarProgress}
                    className="h-2 overflow-hidden rounded-full bg-slate-200"
                  >
                    <div
                      className="h-full bg-indigo-600 transition-all"
                      style={{ width: `${avatarProgress}%` }}
                    />
                  </div>
                  <p role="status" className="mt-1 text-xs text-slate-500">
                    Saving photo: {avatarProgress}%
                  </p>
                </div>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-indigo-700">MY PROFILE</p>
              <h1 className="mt-1 truncate text-2xl font-semibold text-slate-900">
                {visibleProfile.name}
              </h1>
              <p className="mt-1 truncate text-sm text-slate-600">
                {visibleProfile.email}
              </p>
            </div>
          </div>
        </div>

        {(error || success || copyStatus) && (
          <p
            role={error ? "alert" : "status"}
            className={`rounded-lg px-4 py-3 text-sm ${
              error
                ? "border border-red-200 bg-red-50 text-red-700"
                : "border border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            {error || copyStatus || success}
          </p>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-6">
            <h2 className="text-lg font-semibold text-slate-900">
              Personal information
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Your email address is read-only. Email changes require a separate
              verification process.
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-700">
              Full name
              <input
                type="text"
                maxLength={100}
                value={visibleProfile.name}
                disabled={!editing}
                onChange={(event) => updateDraft("name", event.target.value)}
                className="mt-2 h-11 w-full rounded-lg border border-slate-300 px-3 text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 disabled:bg-slate-50 disabled:text-slate-600"
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Email address
              <input
                type="email"
                value={profile.email}
                readOnly
                className="mt-2 h-11 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-slate-500"
              />
            </label>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-6">
            <h2 className="text-lg font-semibold text-slate-900">
              Payment information
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Account default for new trip memberships. Existing trip-specific
              privacy settings are not changed.
            </p>
            <p className="mt-2 text-sm font-medium text-slate-700">
              Current account default: {accountPaymentVisibilityLabel}
            </p>
          </div>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div className="space-y-5">
              <div>
                <p className="text-sm font-medium text-slate-700">
                  Mobile number
                </p>
                <CountryPhoneInput
                  country={phoneCountry}
                  nationalNumber={phoneNationalNumber}
                  disabled={!editing}
                  onCountryChange={setPhoneCountry}
                  onNumberChange={setPhoneNationalNumber}
                />
                {phoneNationalNumber.trim() && (
                  <p className="mt-2 text-xs text-slate-500">
                    Full number:{" "}
                    {phonePreview.value ??
                      `+${getCountryCallingCode(phoneCountry)} ${phoneNationalNumber}`}
                  </p>
                )}
                {!editing && profile.mobileNumber && (
                  <button
                    type="button"
                    onClick={() =>
                      void copyValue(profile.mobileNumber, "mobile number")
                    }
                    className="mt-3 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Copy Number
                  </button>
                )}
              </div>
              <label className="block text-sm font-medium text-slate-700">
                UPI ID
                <input
                  type="text"
                  autoComplete="off"
                  placeholder="yourname@bank"
                  maxLength={320}
                  value={visibleProfile.upiId ?? ""}
                  disabled={!editing}
                  onChange={(event) => {
                    updateDraft("upiId", event.target.value);
                    setUpiRemovalConfirmed(false);
                    setConfirmRemoveUpi(false);
                  }}
                  className="mt-2 h-11 w-full rounded-lg border border-slate-300 px-3 text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 disabled:bg-slate-50 disabled:text-slate-600"
                />
              </label>

              {editing && draft.upiId && !confirmRemoveUpi && (
                <button
                  type="button"
                  onClick={() => setConfirmRemoveUpi(true)}
                  className="text-sm font-semibold text-red-700 hover:text-red-800"
                >
                  Remove UPI ID
                </button>
              )}
              {confirmRemoveUpi && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm text-amber-900">
                    Remove your UPI ID and QR code from your profile?
                  </p>
                  <div className="mt-3 flex gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        updateDraft("upiId", null);
                        setUpiRemovalConfirmed(true);
                        setConfirmRemoveUpi(false);
                      }}
                      className="rounded-md bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      Confirm removal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateDraft("upiId", profile.upiId);
                        setUpiRemovalConfirmed(false);
                        setConfirmRemoveUpi(false);
                      }}
                      className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-white"
                    >
                      Keep UPI ID
                    </button>
                  </div>
                </div>
              )}

              <fieldset disabled={!editing}>
                <legend className="text-sm font-medium text-slate-700">
                  New membership visibility
                </legend>
                <label className="mt-3 flex items-start gap-3 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="paymentVisibility"
                    value="private"
                    checked={visibleProfile.paymentVisibility === "private"}
                    onChange={() => updateDraft("paymentVisibility", "private")}
                    className="mt-1 accent-indigo-600"
                  />
                  <span>
                    <span className="block font-medium">Private</span>
                    <span className="mt-1 block text-xs text-slate-500">
                      Only you can view your payment details in new trips.
                    </span>
                  </span>
                </label>
                <label className="mt-3 flex items-start gap-3 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="paymentVisibility"
                    value="trip_members"
                    checked={visibleProfile.paymentVisibility === "trip_members"}
                    onChange={() =>
                      updateDraft("paymentVisibility", "trip_members")
                    }
                    className="mt-1 accent-indigo-600"
                  />
                  <span>
                    <span className="block font-medium">Trip Members</span>
                    <span className="mt-1 block text-xs text-slate-500">
                      Active members of each new trip can view your payment
                      details.
                    </span>
                  </span>
                </label>
                <label className="mt-3 flex items-start gap-3 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="paymentVisibility"
                    value="receiving_only"
                    checked={
                      visibleProfile.paymentVisibility === "receiving_only"
                    }
                    onChange={() =>
                      updateDraft("paymentVisibility", "receiving_only")
                    }
                    className="mt-1 accent-indigo-600"
                  />
                  <span>
                    <span className="block font-medium">Receiving Only</span>
                    <span className="mt-1 block text-xs text-slate-500">
                      A member can view your details only for a valid pending
                      settlement payable to you.
                    </span>
                  </span>
                </label>
              </fieldset>

              {!editing && profile.upiId && (
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => void copyValue(profile.upiId, "UPI ID")}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Copy UPI ID
                  </button>
                  {payment?.paymentUri && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void copyValue(payment.paymentUri, "payment link")
                        }
                        className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Copy payment link
                      </button>
                      <a
                        href={payment.paymentUri}
                        className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                      >
                        Open UPI payment app
                      </a>
                    </>
                  )}
                </div>
              )}
            </div>

            {!editing && profile.upiId && payment?.qrCodeDataUrl && (
              <div className="mx-auto w-fit rounded-xl border border-slate-200 p-3 text-center sm:p-4 lg:mx-0">
                <Image
                  src={payment.qrCodeDataUrl}
                  alt="QR code for your UPI payment ID"
                  width={192}
                  height={192}
                  unoptimized
                  className="h-40 w-40 sm:h-48 sm:w-48"
                />
                <p className="mt-2 text-xs text-slate-500">
                  Scan to pay your UPI ID
                </p>
                <button
                  type="button"
                  onClick={downloadQrCode}
                  className="mt-3 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Download QR code
                </button>
              </div>
            )}
            {!editing && (!profile.upiId || !payment?.qrCodeDataUrl) && (
              <p className="rounded-xl border border-dashed border-slate-300 p-5 text-sm text-slate-500">
                A payment QR is unavailable until you save a valid UPI ID.
              </p>
            )}
          </div>
          <p className="mt-6 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">
            Payment links only open a payment app; they do not confirm or record
            a completed payment. Never enter or share a UPI PIN, banking
            password, or payment OTP here.
          </p>
        </section>
      </section>
      {photoPreviewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Profile photo preview"
          onClick={() => setPhotoPreviewOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="relative flex max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] items-center justify-center overflow-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-5"
          >
            <button
              type="button"
              onClick={() => setPhotoPreviewOpen(false)}
              aria-label="Close profile photo preview"
              className="absolute right-2 top-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white text-2xl font-medium leading-none text-slate-700 shadow hover:bg-slate-100"
            >
              ×
            </button>
            <ProfileAvatar
              name={visibleProfile.name}
              avatar={visibleAvatar}
              large
            />
          </div>
        </div>
      )}
    </main>
  );
}
