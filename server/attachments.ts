import sharp from "sharp";
import { writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { limits } from "./config.js";
import { ApiError } from "./validation.js";
export async function attachment(value: unknown, dir: string) {
  if (!value) return null;
  if (
    typeof value !== "string" ||
    !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)
  )
    throw new ApiError("INVALID_IMAGE");
  const buffer = Buffer.from(value.split(",")[1], "base64");
  if (buffer.length > limits.image) throw new ApiError("IMAGE_TOO_LARGE", 413);
  let encoded: Buffer;
  try {
    const input = sharp(buffer, {
      limitInputPixels: limits.pixels,
      failOn: "warning",
    });
    const info = await input.metadata();
    if (
      !["png", "jpeg", "webp"].includes(info.format || "") ||
      (info.pages || 1) > 1 ||
      !info.width ||
      !info.height ||
      info.width > 8000 ||
      info.height > 8000
    )
      throw Error();
    encoded = await input.rotate().webp({ quality: 85 }).toBuffer();
  } catch {
    throw new ApiError("INVALID_IMAGE");
  }
  const name = randomUUID() + ".webp";
  try {
    await writeFile(join(dir, "uploads", name), encoded, { flag: "wx" });
    return name;
  } catch {
    await removeAttachment(dir, name);
    throw new ApiError("SERVER_ERROR", 500);
  }
}
export async function removeAttachment(dir: string, name: string | null) {
  if (name) await unlink(join(dir, "uploads", name)).catch(() => {});
}
