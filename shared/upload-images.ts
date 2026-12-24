export interface UploadedImageRef {
  path: string;
  name: string;
  mime: string;
  size: number;
}

const formats: Record<string, string> = { png: "png", jpg: "jpeg", jpeg: "jpeg", gif: "gif", webp: "webp" };
const UPLOAD_PATH = /^\/[^\r\n]*?\/uploads\/upload_[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\/([^/\\\r\n]+?\.(png|jpe?g|gif|webp))$/i;

function validUploadImage(path: string, name: string, mime: string, size: number): UploadedImageRef | null {
  if (!Number.isInteger(size) || size < 0) return null;
  if (path.split("/").some(part => part === ".." || part === ".")) return null;
  const match = UPLOAD_PATH.exec(path);
  if (!match) return null;
  const [, base, ext] = match;
  if (base !== name || mime.toLowerCase() !== "image/" + formats[ext!.toLowerCase()]) return null;
  return { name, path, mime: mime.toLowerCase(), size };
}

/**
 * Extracts validated upload image references from structured `user_message.images`
 * entries emitted by Paseo 0.21+.
 */
export function attachedUploadImages(value: unknown): UploadedImageRef[] {
  if (!Array.isArray(value) || value.length === 0) return [];
  const images: UploadedImageRef[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (
      typeof record.path !== "string" ||
      typeof record.fileName !== "string" ||
      typeof record.mimeType !== "string" ||
      typeof record.size !== "number"
    ) continue;
    const valid = validUploadImage(record.path, record.fileName, record.mimeType, record.size);
    if (!valid || seen.has(valid.path)) continue;
    seen.add(valid.path);
    images.push(valid);
  }
  return images;
}

