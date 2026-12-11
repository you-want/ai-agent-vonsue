/**
 * 第 5 期：服务端图片校验。
 *
 * 前端压缩只是为了体验，不能当安全边界。这里重新做三件事：
 *  1. MIME 白名单（只收 png / jpeg / webp）
 *  2. base64 解码后的真实体积限制
 *  3. 文件头魔数校验，防止把改了扩展名的文件混进来
 */
import {
  extractBase64,
  isImageAttachment,
  MAX_IMAGES_PER_MESSAGE,
  type ChatMessage,
  type ImageAttachment,
} from "@vonsue/shared";

type ValidationResult =
  | { ok: true; messages: ChatMessage[]; imageCount: number }
  | { ok: false; error: string };

export function validateChatAttachments(messages: ChatMessage[]): ValidationResult {
  let imageCount = 0;
  const checked: ChatMessage[] = [];

  for (const message of messages) {
    if (!message.attachments?.length) {
      checked.push(message);
      continue;
    }
    if (message.role !== "user") {
      return { ok: false, error: "只有用户消息可以携带图片" };
    }
    if (message.attachments.length > MAX_IMAGES_PER_MESSAGE) {
      return { ok: false, error: `一条消息最多 ${MAX_IMAGES_PER_MESSAGE} 张图片` };
    }

    const attachments: ImageAttachment[] = [];
    for (const attachment of message.attachments) {
      if (!isImageAttachment(attachment)) {
        return { ok: false, error: "图片格式不合法，只支持 PNG / JPEG / WebP 的 data URL" };
      }
      const base64 = extractBase64(attachment.dataUrl);
      if (!base64) {
        return { ok: false, error: "图片 data URL 无法解析" };
      }
      const bytes = Buffer.from(base64, "base64");
      if (bytes.length === 0) {
        return { ok: false, error: "图片内容为空" };
      }
      if (bytes.length > 2 * 1024 * 1024) {
        return { ok: false, error: "单张图片不能超过 2 MB，请先压缩" };
      }
      if (!hasMatchingMagic(bytes, attachment.mimeType)) {
        return { ok: false, error: "图片文件头与声明的类型不一致" };
      }
      attachments.push({ ...attachment, size: bytes.length });
      imageCount += 1;
    }
    checked.push({ ...message, attachments });
  }

  return { ok: true, messages: checked, imageCount };
}

function hasMatchingMagic(bytes: Buffer, mimeType: ImageAttachment["mimeType"]): boolean {
  if (mimeType === "image/png") {
    return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mimeType === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}
