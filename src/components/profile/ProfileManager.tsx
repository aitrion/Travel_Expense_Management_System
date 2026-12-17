"use client";

import Image from "next/image";
import { useEffect, useState, type CSSProperties } from "react";
import type {
  ProfileData,
  ProfilePaymentData,
} from "@/types/profile";

type ProfileResponse = {
  profile: ProfileData;
  payment: ProfilePaymentData;
};

type ApiResponse = Partial<ProfileResponse> & {
  error?: string;
};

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
}: {
  name: string;
  avatar: string | null;
}) {
  const avatarStyle = safeAvatarStyle(avatar);

  return (
    <div
      role="img"
      aria-label={avatar ? `${name}'s profile photo` : `${name}'s initials`}
      className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-indigo-100 bg-cover bg-center text-xl font-semibold text-indigo-800"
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
  const [copied, setCopied] = useState(false);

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
    setError("");
    setSuccess("");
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

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name,
          mobileNumber: draft.mobileNumber?.trim() || null,
          avatar: draft.avatar?.trim() || null,
          upiId: draft.upiId?.trim() || null,
          paymentVisibility: draft.paymentVisibility,
        }),
      });
      const result = (await response.json()) as ApiResponse;

      if (!response.ok || !result.profile || !result.payment) {
        setError(result.error ?? "We could not update your profile.");
        return;
      }

      setProfile(result.profile);
      setPayment(result.payment);
      setDraft(result.profile);
      setEditing(false);
      setConfirmRemoveUpi(false);
      setUpiRemovalConfirmed(false);
      setSuccess("Your profile has been saved.");
    } catch {
      setError("We could not update your profile right now. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function copyUpiId() {
    if (!profile?.upiId) {
      return;
    }

    try {
      await navigator.clipboard.writeText(profile.upiId);
      setCopied(true);
      setError("");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("We could not copy the UPI ID. You can select and copy it manually.");
    }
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
          <div className="flex items-center gap-4">
            <ProfileAvatar
              name={visibleProfile.name}
              avatar={visibleProfile.avatar}
            />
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
          <span
            className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${
              profile.isEmailVerified
                ? "bg-emerald-50 text-emerald-700"
                : "bg-amber-50 text-amber-700"
            }`}
          >
            Email {profile.isEmailVerified ? "verified" : "not verified"}
          </span>
        </div>

        {(error || success) && (
          <p
            role={error ? "alert" : "status"}
            className={`rounded-lg px-4 py-3 text-sm ${
              error
                ? "border border-red-200 bg-red-50 text-red-700"
                : "border border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            {error || success}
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
            <label className="block text-sm font-medium text-slate-700">
              Mobile number
              <input
                type="tel"
                autoComplete="tel"
                placeholder="+14155552671"
                value={visibleProfile.mobileNumber ?? ""}
                disabled={!editing}
                onChange={(event) =>
                  updateDraft("mobileNumber", event.target.value)
                }
                className="mt-2 h-11 w-full rounded-lg border border-slate-300 px-3 text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 disabled:bg-slate-50 disabled:text-slate-600"
              />
              <span className="mt-2 block text-xs text-slate-500">
                Use international format. Phone verification is not available
                yet.
              </span>
            </label>
            <div className="text-sm font-medium text-slate-700">
              Mobile verification
              <p className="mt-2">
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    profile.isPhoneVerified
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {profile.isPhoneVerified ? "Verified" : "Not verified"}
                </span>
              </p>
            </div>
            <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
              Profile photo URL
              <input
                type="url"
                inputMode="url"
                placeholder="https://example.com/photo.jpg"
                maxLength={2048}
                value={visibleProfile.avatar ?? ""}
                disabled={!editing}
                onChange={(event) => updateDraft("avatar", event.target.value)}
                className="mt-2 h-11 w-full rounded-lg border border-slate-300 px-3 text-slate-900 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 disabled:bg-slate-50 disabled:text-slate-600"
              />
              <span className="mt-2 block text-xs text-slate-500">
                HTTPS image URL only. Photo uploads are unavailable because no
                secure file-storage service is configured.
              </span>
            </label>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-6">
            <h2 className="text-lg font-semibold text-slate-900">
              Payment information
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Your UPI ID is shared only with authenticated members of a trip,
              according to your visibility setting.
            </p>
          </div>
          <div className="grid gap-6 lg:grid-cols-[1fr_auto]">
            <div className="space-y-5">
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
                  Payment visibility
                </legend>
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
                    <span className="block font-medium">
                      Show to authorized members of my trips
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      Active members of a shared trip can access your UPI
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
                    <span className="block font-medium">
                      Show only when I am receiving money
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      Requires a pending settlement from the requesting trip
                      member to you.
                    </span>
                  </span>
                </label>
              </fieldset>

              {!editing && profile.upiId && (
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={copyUpiId}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copied ? "Copied" : "Copy UPI ID"}
                  </button>
                  {payment?.paymentUri && (
                    <a
                      href={payment.paymentUri}
                      className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                    >
                      Open UPI payment app
                    </a>
                  )}
                </div>
              )}
            </div>

            {!editing && profile.upiId && payment?.qrCodeDataUrl && (
              <div className="w-fit rounded-xl border border-slate-200 p-4 text-center">
                <Image
                  src={payment.qrCodeDataUrl}
                  alt="QR code for your UPI payment ID"
                  width={192}
                  height={192}
                  unoptimized
                  className="h-48 w-48"
                />
                <p className="mt-2 text-xs text-slate-500">
                  Scan to pay your UPI ID
                </p>
              </div>
            )}
          </div>
          <p className="mt-6 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">
            Payment links only open a payment app; they do not confirm or record
            a completed payment. Never enter or share a UPI PIN, banking
            password, or payment OTP here.
          </p>
        </section>
      </section>
    </main>
  );
}
