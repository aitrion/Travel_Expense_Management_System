import "server-only";

import { createHash, randomUUID } from "node:crypto";

type CloudinaryConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
};

export type CloudinaryImage = {
  secureUrl: string;
  publicId: string;
};

function getCloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

  if (!cloudName || !apiKey || !apiSecret) {
    return null;
  }

  if (!/^[\w-]+$/.test(cloudName) || !/^\d+$/.test(apiKey)) {
    throw new Error("Cloudinary configuration is invalid.");
  }

  return { cloudName, apiKey, apiSecret };
}

function signParameters(
  parameters: Record<string, string>,
  apiSecret: string,
): string {
  const value = Object.entries(parameters)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, parameter]) => `${key}=${parameter}`)
    .join("&");

  return createHash("sha1")
    .update(`${value}${apiSecret}`)
    .digest("hex");
}

export async function uploadCloudinaryImage(
  userId: string,
  mimeType: string,
  bytes: Buffer,
): Promise<CloudinaryImage> {
  const config = getCloudinaryConfig();
  if (!config) {
    throw new Error("Cloudinary image storage is not configured.");
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const publicId = `travel-expense-management/users/${userId}/${randomUUID()}`;
  const parameters = { public_id: publicId, timestamp };
  const signature = signParameters(parameters, config.apiSecret);
  const form = new FormData();
  form.set("file", `data:${mimeType};base64,${bytes.toString("base64")}`);
  form.set("api_key", config.apiKey);
  form.set("public_id", publicId);
  form.set("timestamp", timestamp);
  form.set("signature", signature);

  let response: Response;
  try {
    response = await fetch(
      `https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`,
      {
        method: "POST",
        body: form,
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      },
    );
  } catch {
    throw new Error("Cloudinary image upload is unavailable.");
  }

  if (!response.ok) {
    throw new Error("Cloudinary could not store this image.");
  }

  const result = (await response.json()) as {
    secure_url?: unknown;
    public_id?: unknown;
  };
  if (
    typeof result.secure_url !== "string" ||
    typeof result.public_id !== "string"
  ) {
    throw new Error("Cloudinary returned an invalid image response.");
  }

  let secureUrl: URL;
  try {
    secureUrl = new URL(result.secure_url);
  } catch {
    throw new Error("Cloudinary returned an invalid image URL.");
  }
  if (
    secureUrl.protocol !== "https:" ||
    secureUrl.username ||
    secureUrl.password
  ) {
    throw new Error("Cloudinary returned an invalid image URL.");
  }

  return { secureUrl: secureUrl.toString(), publicId: result.public_id };
}

export async function deleteCloudinaryImage(
  userId: string,
  publicId: string,
): Promise<void> {
  const config = getCloudinaryConfig();
  if (!config) {
    throw new Error("Cloudinary image storage is not configured.");
  }

  const userAssetPrefix = `travel-expense-management/users/${userId}/`;
  if (
    !publicId.startsWith(userAssetPrefix) ||
    !/^[\w/-]+$/.test(publicId)
  ) {
    throw new Error("Cloudinary image ownership could not be verified.");
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const parameters = { public_id: publicId, timestamp };
  const signature = signParameters(parameters, config.apiSecret);
  const form = new URLSearchParams({
    api_key: config.apiKey,
    public_id: publicId,
    timestamp,
    signature,
  });

  let response: Response;
  try {
    response = await fetch(
      `https://api.cloudinary.com/v1_1/${config.cloudName}/image/destroy`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      },
    );
  } catch {
    throw new Error("Cloudinary image removal is unavailable.");
  }

  if (!response.ok) {
    throw new Error("Cloudinary could not remove this image.");
  }

  const result = (await response.json()) as { result?: unknown };
  if (result.result !== "ok" && result.result !== "not found") {
    throw new Error("Cloudinary could not remove this image.");
  }
}
