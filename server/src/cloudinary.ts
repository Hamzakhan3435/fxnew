import { v2 as cloudinary } from "cloudinary";
import { randomUUID } from "node:crypto";
import { cloudinaryConfigured, config } from "./config.js";

export const ALLOWED_IMAGE_FORMATS = ["jpg", "jpeg", "png", "webp", "avif"] as const;
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;

export interface SignedUpload {
  uploadUrl: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  publicId: string;
  allowedFormats: string;
  overwrite: boolean;
  maxBytes: number;
}

/**
 * Server-side signed upload parameters. The API secret never leaves the
 * server; the browser uploads directly to Cloudinary with exactly these
 * signed fields (any change breaks the signature). Type/size are validated
 * before signing and the format allow-list is enforced by Cloudinary.
 */
export function signUpload(input: { contentType: string; sizeBytes: number }): SignedUpload {
  if (!cloudinaryConfigured) throw new Error("Cloudinary is not configured");
  if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(input.contentType)) {
    throw new Error(`Unsupported image type ${input.contentType}`);
  }
  if (input.sizeBytes <= 0 || input.sizeBytes > config.MAX_IMAGE_BYTES) {
    throw new Error(`Image must be between 1 and ${config.MAX_IMAGE_BYTES} bytes`);
  }
  const timestamp = Math.round(Date.now() / 1000);
  const folder = config.CLOUDINARY_UPLOAD_FOLDER;
  const publicId = `${folder}/${randomUUID()}`;
  const params = {
    timestamp,
    folder,
    public_id: publicId,
    allowed_formats: ALLOWED_IMAGE_FORMATS.join(","),
    overwrite: false
  };
  const signature = cloudinary.utils.api_sign_request(
    params as unknown as Record<string, string | number | boolean>,
    config.CLOUDINARY_API_SECRET as string
  );
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${config.CLOUDINARY_CLOUD_NAME}/image/upload`,
    apiKey: config.CLOUDINARY_API_KEY as string,
    timestamp,
    signature,
    folder,
    publicId,
    allowedFormats: params.allowed_formats,
    overwrite: false,
    maxBytes: config.MAX_IMAGE_BYTES
  };
}
