/**
 * 第 5 期：多模态附件的共享约定。
 *
 * 这里只放两端都能用的类型和结构判断；真正的安全校验在服务端
 * （apps/web/src/lib/multimodal.ts），因为 base64 解码与文件头检查
 * 需要 Node 的 Buffer，不能塞进浏览器包。
 */
import type { ImageAttachment } from "./providers/types";

export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];

/** 一条消息最多几张图。再多会让请求体和 token 成本都失控 */
export const MAX_IMAGES_PER_MESSAGE = 3;
/** 单图压缩后的最大字节数（2 MB） */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

/** 只做结构判断，不做体积与文件头校验（那一步必须在服务端） */
export function isImageAttachment(value: unknown): value is ImageAttachment {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ImageAttachment>;
  return (
    item.type === "image" &&
    (item.mimeType === "image/png" ||
      item.mimeType === "image/jpeg" ||
      item.mimeType === "image/webp") &&
    typeof item.dataUrl === "string" &&
    DATA_URL_RE.test(item.dataUrl) &&
    (!item.name || (typeof item.name === "string" && item.name.length <= 120)) &&
    (item.size === undefined ||
      (typeof item.size === "number" && Number.isFinite(item.size) && item.size > 0))
  );
}

/** 从 data URL 里取出 base64 正文，供服务端解码校验 */
export function extractBase64(dataUrl: string): string | null {
  const match = DATA_URL_RE.exec(dataUrl);
  return match?.[2] ?? null;
}

/** 给 UI 用的简短体积文案 */
export function formatImageSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "图片";
  return bytes < 1024 * 1024
    ? `${Math.round(bytes / 1024)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
