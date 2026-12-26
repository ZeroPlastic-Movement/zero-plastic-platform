import { ApiError, api } from "./api";

export type UploadFolder =
  | "project-photos"
  | "project-flyers"
  | "report-photos"
  | "report-files"
  | "partner-logos"
  | "excellence-evidence"
  | "excellence-private"
  | "publish-photos";

export const MAX_UPLOAD_MB = 5;

/** Uploads a file through the API (no bucket CORS needed) and returns its public URL. */
export async function uploadFile(
  folder: UploadFolder,
  file: File,
): Promise<string> {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    throw new ApiError(
      413,
      "PAYLOAD_TOO_LARGE",
      `The file is too large. Maximum is ${MAX_UPLOAD_MB} MB.`,
    );
  }
  const res = await api<{ publicUrl: string }>(
    `/portal/media/upload?folder=${folder}`,
    {
      method: "POST",
      rawBody: file,
    },
  );
  return res.publicUrl;
}
