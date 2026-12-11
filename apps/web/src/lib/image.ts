/**
 * 第 5 期：浏览器侧图片压缩。
 *
 * 目标不是安全（安全在服务端做），而是把手机拍的几 MB 大图压到
 * 最长边 768px、JPEG 0.82，避免 localStorage 和请求体被 base64 撑爆。
 */
import {
  IMAGE_MIME_TYPES,
  MAX_IMAGES_PER_MESSAGE,
  type ImageAttachment,
  type ImageMimeType,
} from "@vonsue/shared";

const MAX_EDGE = 768;
const RAW_FILE_LIMIT = 12 * 1024 * 1024;

export async function fileToAttachment(file: File): Promise<ImageAttachment> {
  if (!IMAGE_MIME_TYPES.includes(file.type as ImageMimeType)) {
    throw new Error("只支持 PNG / JPEG / WebP 图片");
  }
  if (file.size > RAW_FILE_LIMIT) {
    throw new Error("原图超过 12 MB，请先压缩再上传");
  }

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("浏览器不支持 Canvas，无法压缩图片");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  // 统一转 JPEG：体积可控，且绕开 PNG 透明通道在缩略图里的额外开销
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const size = atob(base64).length;

  return {
    type: "image",
    mimeType: "image/jpeg",
    name: file.name.slice(0, 120),
    dataUrl,
    size,
  };
}

export async function filesToAttachments(files: File[]): Promise<ImageAttachment[]> {
  const images = files.filter((file) => file.type.startsWith("image/"));
  if (images.length === 0) throw new Error("没有找到图片文件");
  if (images.length > MAX_IMAGES_PER_MESSAGE) {
    throw new Error(`一次最多 ${MAX_IMAGES_PER_MESSAGE} 张图片`);
  }
  return Promise.all(images.map(fileToAttachment));
}
