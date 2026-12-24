/**
 * Trace 脱敏：可观测性不能变成新的泄露口。
 *
 * 三条纪律：
 *  1. 默认不记录 System Prompt 全文、API Key、Authorization、图片 base64
 *  2. 属性 key 命中敏感词直接丢弃；文本值做正则打码并截断
 *  3. trace 只存在进程内，按 userId 隔离，不落盘、不随日志外发
 */
import type { SpanAttributes, SpanAttributeValue } from "./types";

const SENSITIVE_KEY =
  /key|token|secret|password|passwd|auth|credential|prompt|system|dataurl|image|email|phone|cookie|session/i;

const DEFAULT_MAX_TEXT = 240;

export function redactText(input: string, maxLen = DEFAULT_MAX_TEXT): string {
  let text = input;
  // 图片 data URL / 长 base64
  text = text.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, "[image]");
  text = text.replace(/\b[A-Za-z0-9+/=]{60,}\b/g, "[blob]");
  // 常见密钥形态
  text = text.replace(/\b(sk|pk|api)[-_][A-Za-z0-9_-]{12,}\b/gi, "[redacted-key]");
  text = text.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]");
  // 邮箱与手机号
  text = text.replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, "[email]");
  text = text.replace(/\b1[3-9]\d{9}\b/g, "[phone]");
  // 压缩换行，避免 UI 里撑爆单行
  text = text.replace(/\s+/g, " ").trim();
  if (text.length > maxLen) return `${text.slice(0, maxLen)}…`;
  return text;
}

export function redactValue(value: SpanAttributeValue): SpanAttributeValue {
  if (typeof value === "string") return redactText(value);
  return value;
}

export function redactAttributes(attrs: SpanAttributes): SpanAttributes {
  const out: SpanAttributes = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined) continue;
    if (SENSITIVE_KEY.test(key)) continue;
    out[key] = redactValue(value);
  }
  return out;
}

/** 错误文案同样要脱敏，防止厂商把请求头或 key 拼进异常信息 */
export function redactError(message: string): string {
  return redactText(message, 320);
}
