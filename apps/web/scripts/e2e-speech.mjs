/**
 * 第 5 期语音识别修复的回归测试。
 * 往页面注入一个「永远抛 network」的假 SpeechRecognition，
 * 验证：遇到 network 会自动重试 SPEECH_MAX_RETRIES 次，最后给出换 Edge/Safari 的可操作提示。
 *
 * 用法：
 *   1) LLM_DRIVER=mock pnpm --filter @vonsue/web exec next start -p 3211
 *   2) Chrome: --headless --remote-debugging-port=9225 --user-data-dir=/tmp/chrome-e2e-speech
 *   3) node scripts/e2e-speech.mjs
 */
const DEBUG = process.env.SPEECH_DEBUG ?? "http://127.0.0.1:9225";
const APP = process.env.SPEECH_APP ?? "http://127.0.0.1:3211";

const targets = await fetch(`${DEBUG}/json`).then((r) => r.json());
const target = targets.find((item) => item.type === "page");
if (!target) throw new Error("没有可用的 Chrome 页面");

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

let seq = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (!message.id || !pending.has(message.id)) return;
  const { resolve, reject } = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) reject(new Error(message.error.message));
  else resolve(message.result);
});

function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const res = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.text);
  }
  return res.result.value;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await send("Page.enable");
await send("Runtime.enable");

// 文档加载前注入假识别器，确保 React 事件处理时拿到的是它
await send("Page.addScriptToEvaluateOnNewDocument", {
  source: `
    (() => {
      window.__speechStarts = 0;
      class FakeRecognition {
        constructor() {
          this.lang = ""; this.continuous = false; this.interimResults = false;
          this.onresult = null; this.onerror = null; this.onend = null;
        }
        start() {
          window.__speechStarts += 1;
          setTimeout(() => {
            if (this.onerror) this.onerror({ error: "network" });
            if (this.onend) this.onend();
          }, 10);
        }
        stop() { if (this.onend) this.onend(); }
      }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = FakeRecognition;
    })();
  `,
});

await send("Page.navigate", { url: APP });
await sleep(2500);

// 点击麦克风按钮
const clicked = await evaluate(`(() => {
  const btn = Array.from(document.querySelectorAll('button'))
    .find((b) => (b.title || '').includes('语音输入'));
  if (!btn) return false;
  btn.click();
  return true;
})()`);

if (!clicked) throw new Error("没找到麦克风按钮");

// 初始 1 次 + 重试 2 次，间隔 400/800ms，留足时间
await sleep(2200);

const result = await evaluate(`({
  starts: window.__speechStarts,
  error: Array.from(document.querySelectorAll('p'))
    .map((p) => p.textContent || '')
    .find((t) => t.includes('语音') || t.includes('Edge') || t.includes('Safari')) || ''
})`);

console.log("识别启动次数:", result.starts);
console.log("错误提示:", result.error);

const checks = [
  ["network 触发了自动重试（期望 3 次）", result.starts === 3],
  ["提示改为换 Edge / Safari", result.error.includes("Edge") && result.error.includes("Safari")],
  ["不再是干巴巴的『连接失败』", !result.error.includes("语音识别服务连接失败")],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? "✓" : "✗"} ${name}`);
  if (!ok) failed += 1;
}

ws.close();
if (failed) {
  console.error(`\n${failed} 项未通过`);
  process.exit(1);
}
console.log("\n全部通过");
