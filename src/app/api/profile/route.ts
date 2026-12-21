import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { NextResponse } from "next/server";
import {
  deleteCloudinaryImage,
  uploadCloudinaryImage,
} from "@/lib/cloudinary";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import {
  serializeProfile,
  UPI_ID_PATTERN,
} from "@/lib/profile";
import TripMemberModel from "@/models/TripMember";
import UserModel from "@/models/User";
import type { PaymentVisibility } from "@/types/profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROFILE_FIELDS =
  "name email isEmailVerified mobileNumber isPhoneVerified avatar upiId paymentVisibility";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };
const MAX_AVATAR_SIZE = 5 * 1024 * 1024;
const AVATAR_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
type AvatarAction = "keep" | "remove" | "upload";

function isPaymentVisibility(value: unknown): value is PaymentVisibility {
  return (
    value === "private" ||
    value === "trip_members" ||
    value === "receiving_only"
  );
}

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: PRIVATE_HEADERS,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExpectedImageSignature(mimeType: string, bytes: Buffer): boolean {
  if (
    mimeType === "image/jpeg" &&
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return true;
  }

  if (
    mimeType === "image/png" &&
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    return true;
  }

  return (
    mimeType === "image/webp" &&
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  );
}

function avatarMatchFilter(
  userId: string,
  avatar: string | undefined,
  storageId: string | undefined,
) {
  const clauses: Record<string, unknown>[] = [
    storageId
      ? { avatarStorageId: storageId }
      : {
          $or: [
            { avatarStorageId: { $exists: false } },
            { avatarStorageId: null },
          ],
        },
    avatar
      ? { avatar }
      : { $or: [{ avatar: { $exists: false } }, { avatar: null }] },
  ];

  return { _id: userId, $and: clauses };
}

export async function GET() {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  try {
    await connectToDatabase();
    const user = await UserModel.findById(sessionUser.id)
      .select(PROFILE_FIELDS)
      .exec();

    if (!user) {
      return jsonResponse({ error: "Profile not found." }, 404);
    }

    return jsonResponse(await serializeProfile(user));
  } catch {
    console.error("Profile could not be loaded.");
    return jsonResponse(
      { error: "We could not load your profile right now." },
      500,
    );
  }
}

export async function PATCH(request: Request) {
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  let body: unknown;
  let avatarAction: AvatarAction = "keep";
  let avatarFile: File | null = null;
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.toLowerCase().startsWith("multipart/form-data")) {
    const contentLength = Number(request.headers.get("content-length"));
    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_AVATAR_SIZE + 64_000
    ) {
      return jsonResponse(
        { error: "Choose an image that is 5 MB or smaller." },
        413,
      );
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return jsonResponse({ error: "Submit valid profile details." }, 400);
    }

    const file = form.get("avatar");
    const action = form.get("avatarAction");
    const serializedProfile = form.get("profile");
    if (
      Array.from(form.keys()).some(
        (key) => !["avatar", "avatarAction", "profile"].includes(key),
      ) ||
      form.getAll("profile").length !== 1 ||
      form.getAll("avatarAction").length !== 1 ||
      form.getAll("avatar").length > 1 ||
      typeof serializedProfile !== "string" ||
      (action !== "keep" && action !== "remove" && action !== "upload")
    ) {
      return jsonResponse({ error: "Submit valid profile details." }, 400);
    }

    try {
      body = JSON.parse(serializedProfile) as unknown;
    } catch {
      return jsonResponse({ error: "Submit valid profile details." }, 400);
    }
    avatarAction = action;
    if (file instanceof File) {
      avatarFile = file;
    } else if (file !== null) {
      return jsonResponse({ error: "Choose a valid image file." }, 400);
    }
    if (
      (avatarAction === "upload") !== (avatarFile !== null) ||
      (avatarFile && avatarAction !== "upload")
    ) {
      return jsonResponse({ error: "Choose a valid image file." }, 400);
    }
  } else {
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Submit valid profile details." }, 400);
    }
  }

  if (!isRecord(body)) {
    return jsonResponse({ error: "Submit valid profile details." }, 400);
  }

  if ("email" in body) {
    return jsonResponse(
      { error: "Email cannot be changed through profile settings." },
      400,
    );
  }

  const editableFields = new Set([
    "name",
    "mobileNumber",
    "upiId",
    "paymentVisibility",
  ]);
  if (
    Object.keys(body).some((field) => !editableFields.has(field)) ||
    Object.keys(body).length === 0
  ) {
    return jsonResponse({ error: "The profile fields are invalid." }, 400);
  }

  let avatarBytes: Buffer | null = null;
  if (avatarFile) {
    if (avatarFile.size === 0) {
      return jsonResponse({ error: "Choose a non-empty image file." }, 400);
    }
    if (avatarFile.size > MAX_AVATAR_SIZE) {
      return jsonResponse(
        { error: "Choose an image that is 5 MB or smaller." },
        413,
      );
    }
    if (!AVATAR_TYPES.has(avatarFile.type)) {
      return jsonResponse(
        { error: "Choose a JPG, PNG, or WebP image." },
        400,
      );
    }

    try {
      avatarBytes = Buffer.from(await avatarFile.arrayBuffer());
    } catch {
      return jsonResponse({ error: "Could not read the selected image." }, 400);
    }
    if (!hasExpectedImageSignature(avatarFile.type, avatarBytes)) {
      return jsonResponse(
        { error: "The selected file is not a valid supported image." },
        400,
      );
    }
  }

  const setFields: Record<string, unknown> = {};
  const unsetFields: Record<string, 1> = {};

  if ("name" in body) {
    if (
      typeof body.name !== "string" ||
      !body.name.trim() ||
      body.name.trim().length > 100 ||
      /[\u0000-\u001f\u007f]/.test(body.name)
    ) {
      return jsonResponse({ error: "Enter a valid full name." }, 400);
    }
    setFields.name = body.name.trim();
  }

  if ("mobileNumber" in body) {
    if (body.mobileNumber === null || body.mobileNumber === "") {
      unsetFields.mobileNumber = 1;
    } else if (typeof body.mobileNumber === "string") {
      const input = body.mobileNumber.trim();
      const phoneNumber =
        input.startsWith("+")
          ? parsePhoneNumberFromString(input, { extract: false })
          : undefined;
      const phoneType = phoneNumber?.getType();

      if (
        !phoneNumber?.isValid() ||
        (phoneType &&
          phoneType !== "MOBILE" &&
          phoneType !== "FIXED_LINE_OR_MOBILE")
      ) {
        return jsonResponse(
          {
            error:
              "Enter a valid mobile number in international format, such as +14155552671.",
          },
          400,
        );
      }

      setFields.mobileNumber = phoneNumber.number;
    } else {
      return jsonResponse({ error: "Enter a valid mobile number." }, 400);
    }

    setFields.isPhoneVerified = false;
  }

  if ("upiId" in body) {
    if (body.upiId === null || body.upiId === "") {
      unsetFields.upiId = 1;
    } else if (typeof body.upiId === "string") {
      const upiId = body.upiId.trim();
      if (!UPI_ID_PATTERN.test(upiId)) {
        return jsonResponse({ error: "Enter a valid UPI ID." }, 400);
      }
      setFields.upiId = upiId;
    } else {
      return jsonResponse({ error: "Enter a valid UPI ID." }, 400);
    }
  }

  if ("paymentVisibility" in body) {
    if (!isPaymentVisibility(body.paymentVisibility)) {
      return jsonResponse(
        { error: "Choose a valid payment visibility option." },
        400,
      );
    }
    setFields.paymentVisibility = body.paymentVisibility;
  }

  let uploadedAvatar:
    | Awaited<ReturnType<typeof uploadCloudinaryImage>>
    | undefined;
  let uploadedAvatarCleanupFailed = false;
  try {
    await connectToDatabase();
    const needsCurrentUser =
      avatarAction !== "keep" || "paymentVisibility" in body;
    const currentUser = needsCurrentUser
      ? await UserModel.findById(sessionUser.id)
          .select("+avatarStorageId")
          .exec()
      : null;

    if (needsCurrentUser && !currentUser) {
      return jsonResponse({ error: "Profile not found." }, 404);
    }

    if ("paymentVisibility" in body && currentUser) {
      await TripMemberModel.updateMany(
        {
          user: sessionUser.id,
          $or: [
            { paymentVisibility: { $exists: false } },
            { paymentVisibility: null },
          ],
        },
        {
          $set: {
            paymentVisibility:
              currentUser.paymentVisibility ?? "receiving_only",
          },
        },
      ).exec();
    }

    if (avatarAction === "upload" && avatarFile && avatarBytes) {
      uploadedAvatar = await uploadCloudinaryImage(
        sessionUser.id,
        avatarFile.type,
        avatarBytes,
      );
      setFields.avatar = uploadedAvatar.secureUrl;
      setFields.avatarStorageId = uploadedAvatar.publicId;
    } else if (avatarAction === "remove") {
      unsetFields.avatar = 1;
      unsetFields.avatarStorageId = 1;
    }

    const update: Record<string, unknown> = {};
    if (Object.keys(setFields).length > 0) {
      update.$set = setFields;
    }
    if (Object.keys(unsetFields).length > 0) {
      update.$unset = unsetFields;
    }

    let updatedUser;
    try {
      updatedUser =
        avatarAction !== "keep" && currentUser
          ? await UserModel.findOneAndUpdate(
              avatarMatchFilter(
                sessionUser.id,
                currentUser.avatar,
                currentUser.avatarStorageId,
              ),
              update,
              { new: true, runValidators: true },
            )
              .select(PROFILE_FIELDS)
              .exec()
          : await UserModel.findByIdAndUpdate(
              sessionUser.id,
              update,
              { new: true, runValidators: true },
            )
              .select(PROFILE_FIELDS)
              .exec();
    } catch (error) {
      if (uploadedAvatar) {
        try {
          await deleteCloudinaryImage(
            sessionUser.id,
            uploadedAvatar.publicId,
          );
        } catch (cleanupError) {
          uploadedAvatarCleanupFailed = true;
          console.error("Uncommitted profile image cleanup failed.", cleanupError);
        }
      }
      throw error;
    }

    if (!updatedUser) {
      if (uploadedAvatar) {
        try {
          await deleteCloudinaryImage(
            sessionUser.id,
            uploadedAvatar.publicId,
          );
        } catch (cleanupError) {
          uploadedAvatarCleanupFailed = true;
          console.error("Uncommitted profile image cleanup failed.", cleanupError);
        }
      }
      return jsonResponse(
        {
          error: uploadedAvatarCleanupFailed
            ? "Your photo was not saved and its temporary image could not be removed. Contact support."
            : "Your profile photo changed while you were editing. Reload your profile and try again.",
        },
        409,
      );
    }

    let warning: string | undefined;
    if (
      avatarAction !== "keep" &&
      currentUser?.avatarStorageId &&
      currentUser.avatarStorageId !== uploadedAvatar?.publicId
    ) {
      try {
        await deleteCloudinaryImage(
          sessionUser.id,
          currentUser.avatarStorageId,
        );
      } catch (error) {
        console.error("Previous profile image cleanup failed.", error);
        warning =
          "Your profile was saved, but the previous image could not be removed from storage.";
      }
    }

    return jsonResponse({ ...(await serializeProfile(updatedUser)), warning });
  } catch (error) {
    console.error("Profile could not be updated.", error);
    return jsonResponse(
      {
        error: uploadedAvatarCleanupFailed
          ? "Your profile was not saved and the uploaded photo could not be cleaned up automatically. Contact support."
          : error instanceof Error &&
              error.message === "Cloudinary image storage is not configured."
            ? "Profile photo storage is not configured yet."
            : "We could not update your profile right now.",
      },
      500,
    );
  }
}
