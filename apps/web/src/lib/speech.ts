/**
 * 第 5 期：浏览器语音能力封装。
 *
 * 这里不调用任何大模型 API：
 * - 语音输入 = Web Speech API 的 SpeechRecognition，把声音转成文字
 * - 朗读 = speechSynthesis，把文字读出来
 * 它们都是浏览器功能，模型从头到尾只处理文字和图片。
 */

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike {
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface SpeechWindow {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
  speechSynthesis?: SpeechSynthesis;
  isSecureContext?: boolean;
}

function speechWindow(): SpeechWindow | null {
  if (typeof window === "undefined") return null;
  return window as unknown as SpeechWindow;
}

/** Chrome / Edge 里通常叫 webkitSpeechRecognition，标准名也在逐步铺开 */
export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = speechWindow();
  if (!win) return null;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/** 语音识别要求安全上下文：localhost 或 HTTPS */
export function canUseSpeechInput(): boolean {
  const win = speechWindow();
  return Boolean(getSpeechRecognitionCtor() && win?.isSecureContext);
}

export function createSpeechRecognition(): SpeechRecognitionLike | null {
  const Ctor = getSpeechRecognitionCtor();
  return Ctor ? new Ctor() : null;
}

/** 朗读回答。返回 false 表示浏览器不支持，UI 会给出提示 */
export function speak(text: string): boolean {
  const win = speechWindow();
  if (!win?.speechSynthesis || !text.trim()) return false;
  win.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "zh-CN";
  utterance.rate = 1;
  win.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking(): void {
  speechWindow()?.speechSynthesis?.cancel();
}

/**
 * 各家浏览器用的语音后端不同，国内可用性差别很大：
 * - Chrome：走 Google 语音服务，国内基本连不上，必现 network 错误
 * - Edge：走微软 Azure 服务，国内通常可用
 * - Safari：走 Apple 服务，macOS/iOS 上通常可用
 * 代码改不了浏览器用的是哪家服务，所以只能在提示里如实说清楚。
 */
export type SpeechBrowser = "edge" | "chrome" | "safari" | "other";

export function getSpeechBrowser(): SpeechBrowser {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  if (/Edg\//i.test(ua) || /Edge\//i.test(ua) || /EdgA\//i.test(ua)) return "edge";
  if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) return "chrome";
  if (/Safari\//i.test(ua)) return "safari";
  return "other";
}

/** Chrome 用户提前给一句提醒，别等点了麦克风才发现连不上 */
export function getSpeechBackendTip(): string {
  const browser = getSpeechBrowser();
  if (browser === "chrome") {
    return "Chrome 的语音识别走 Google 服务，国内常连不上；建议换 Edge 或 Safari，也可以直接打字。";
  }
  return "";
}

/** 把浏览器给的识别错误码翻成人话；network 按浏览器给可操作的引导 */
export function describeSpeechError(code: string): string {
  if (code === "not-allowed" || code === "service-not-allowed") {
    return "麦克风权限被拒绝，请在浏览器地址栏允许麦克风";
  }
  if (code === "no-speech") return "没听到声音，再试一次";
  if (code === "network") {
    const tip = getSpeechBackendTip();
    return tip || "语音识别服务暂时连不上，请检查网络后重试，也可以直接打字输入。";
  }
  if (code === "aborted") return "语音识别已取消";
  return `语音识别失败：${code}`;
}
