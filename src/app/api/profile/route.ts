import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/mongodb";
import {
  serializeProfile,
  UPI_ID_PATTERN,
} from "@/lib/profile";
import UserModel from "@/models/User";
import type { PaymentVisibility } from "@/types/profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROFILE_FIELDS =
  "name email isEmailVerified mobileNumber isPhoneVerified avatar upiId paymentVisibility";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function isPaymentVisibility(value: unknown): value is PaymentVisibility {
  return value === "trip_members" || value === "receiving_only";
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
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Submit valid profile details." }, 400);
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
    "avatar",
    "upiId",
    "paymentVisibility",
  ]);
  if (
    Object.keys(body).some((field) => !editableFields.has(field)) ||
    Object.keys(body).length === 0
  ) {
    return jsonResponse({ error: "The profile fields are invalid." }, 400);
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

  if ("avatar" in body) {
    if (body.avatar === null || body.avatar === "") {
      unsetFields.avatar = 1;
    } else if (typeof body.avatar === "string" && body.avatar.length <= 2048) {
      try {
        const avatarUrl = new URL(body.avatar.trim());
        if (
          avatarUrl.protocol !== "https:" ||
          avatarUrl.username ||
          avatarUrl.password
        ) {
          return jsonResponse(
            { error: "Profile photo URLs must use HTTPS." },
            400,
          );
        }
        setFields.avatar = avatarUrl.toString();
      } catch {
        return jsonResponse({ error: "Enter a valid profile photo URL." }, 400);
      }
    } else {
      return jsonResponse(
        { error: "Profile photo URLs must be valid and at most 2048 characters." },
        400,
      );
    }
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

  const update: Record<string, unknown> = {};
  if (Object.keys(setFields).length > 0) {
    update.$set = setFields;
  }
  if (Object.keys(unsetFields).length > 0) {
    update.$unset = unsetFields;
  }

  try {
    await connectToDatabase();
    const user = await UserModel.findByIdAndUpdate(
      sessionUser.id,
      update,
      { new: true, runValidators: true },
    )
      .select(PROFILE_FIELDS)
      .exec();

    if (!user) {
      return jsonResponse({ error: "Profile not found." }, 404);
    }

    return jsonResponse(await serializeProfile(user));
  } catch {
    console.error("Profile could not be updated.");
    return jsonResponse(
      { error: "We could not update your profile right now." },
      500,
    );
  }
}
