/**
 * 第 5 期端到端验证。
 * 先启动 `LLM_DRIVER=mock pnpm exec next start -p 3210`，再运行本脚本。
 */
import { readFile } from "node:fs/promises";

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3210";
const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const validPng = (name = "pixel.png") => ({
  type: "image",
  mimeType: "image/png",
  name,
  dataUrl: `data:image/png;base64,${PNG_1PX}`,
  size: 70,
});

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function waitForServer() {
  for (let i = 0; i < 30; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/knowledge`, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return;
    } catch {
      // 还没起来，继续等
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`服务没有在 ${BASE} 启动`);
}

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, headers: res.headers };
}

function chatBody(messages, extra = {}) {
  return {
    messages,
    personaId: "vonsue:v2",
    enableTools: false,
    enableMemory: true,
    sessionId: "e2e-ep05-session",
    userId: "e2e-ep05-user",
    ...extra,
  };
}

function eventsFrom(text) {
  return text
    .split("\n\n")
    .map((chunk) => chunk.split("\n").find((line) => line.startsWith("data:")))
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line.slice(5).trim());
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/** SSE 的 delta 是一个字一个字发的，断言前要先把文本拼回来 */
function replyTextFrom(text) {
  return eventsFrom(text)
    .filter((event) => event.type === "delta")
    .map((event) => event.text)
    .join("");
}

await waitForServer();
console.log("第 5 期 E2E 验证");

// 1) 纯文本仍然能走通
{
  const res = await post("/api/chat", chatBody([{ role: "user", content: "你好" }]));
  check("纯文本对话返回 200", res.status === 200, String(res.status));
  check("mock 模式如实声明演示", replyTextFrom(res.text).includes("演示模式"));
}

// 2) 合法图片：链路通，且不编造识别结果
{
  const res = await post(
    "/api/chat",
    chatBody([
      { role: "user", content: "这张图里有什么？", attachments: [validPng()] },
    ])
  );
  check("合法 PNG 返回 200", res.status === 200, res.text.slice(0, 120));
  check("响应头标记 1 张图片", res.headers.get("X-Vonsue-Images") === "1");
  check("mock 不假装看懂图片", replyTextFrom(res.text).includes("不能假装看懂内容"));
  check("mock 不泄露 data URL", !res.text.includes("data:image"));
}

// 3) 关闭识图：附件被服务端剥掉
{
  const res = await post(
    "/api/chat",
    chatBody(
      [{ role: "user", content: "这张图里有什么？", attachments: [validPng()] }],
      { enableVision: false }
    )
  );
  check("识图关闭返回 200", res.status === 200);
  check("响应头图片数为 0", res.headers.get("X-Vonsue-Images") === "0");
  check("关闭后不进入图片回答分支", !replyTextFrom(res.text).includes("收到了 1 张图片"));
}

// 4) 非法 MIME
{
  const res = await post(
    "/api/chat",
    chatBody([
      {
        role: "user",
        content: "看一张图",
        attachments: [{ ...validPng(), mimeType: "image/gif" }],
      },
    ])
  );
  check("GIF 被拒绝 400", res.status === 400, String(res.status));
  check("错误信息说明白名单", res.text.includes("只支持 PNG"));
}

// 5) 文件头与声明类型不一致
{
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const res = await post(
    "/api/chat",
    chatBody([
      {
        role: "user",
        content: "看一张图",
        attachments: [
          {
            ...validPng(),
            dataUrl: `data:image/png;base64,${jpegBytes.toString("base64")}`,
          },
        ],
      },
    ])
  );
  check("魔数不匹配被拒绝 400", res.status === 400, res.text.slice(0, 120));
  check("错误信息说明文件头", res.text.includes("文件头"));
}

// 6) 超过 2 MB
{
  const big = Buffer.alloc(2 * 1024 * 1024 + 32, 0x41);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(big, 0);
  const res = await post(
    "/api/chat",
    chatBody([
      {
        role: "user",
        content: "看一张图",
        attachments: [{ ...validPng(), dataUrl: `data:image/png;base64,${big.toString("base64")}` }],
      },
    ])
  );
  check("超大图片被拒绝 400", res.status === 400, String(res.status));
  check("错误信息说明 2 MB 限制", res.text.includes("2 MB"));
}

// 7) 超过 3 张
{
  const res = await post(
    "/api/chat",
    chatBody([
      {
        role: "user",
        content: "看三张图",
        attachments: [validPng("a.png"), validPng("b.png"), validPng("c.png"), validPng("d.png")],
      },
    ])
  );
  check("4 张图片被拒绝 400", res.status === 400, res.text.slice(0, 120));
}

// 8) 伪造 assistant 附件
{
  const res = await post(
    "/api/chat",
    chatBody([
      { role: "assistant", content: "我可以带图", attachments: [validPng()] },
      { role: "user", content: "你好" },
    ])
  );
  check("assistant 附件被拒绝 400", res.status === 400, res.text.slice(0, 120));
}

// 9) 图片不进 RAG：文字问题仍能命中知识库，且响应里没有 base64
{
  const doc = await post("/api/knowledge", {
    title: "ep05 验证文档",
    content: "ep05needle 是只存在于这份知识库文档里的验证短语，用于确认检索仍然基于文字问题。",
  });
  const id = JSON.parse(doc.text)?.document?.id;
  const res = await post(
    "/api/chat",
    chatBody([
      {
        role: "user",
        content: "ep05needle 是什么意思？",
        attachments: [validPng()],
      },
    ])
  );
  const events = eventsFrom(res.text);
  check("带图请求仍能命中知识库", events.some((event) => event.type === "citation"));
  check("知识库响应不含图片 base64", !res.text.includes("data:image"));
  if (id) {
    await fetch(`${BASE}/api/knowledge?id=${id}`, { method: "DELETE" });
  }
}

// 10) 静态检查浏览器语音能力与 UI 入口
{
  const speech = await readFile(new URL("../src/lib/speech.ts", import.meta.url), "utf8");
  const input = await readFile(new URL("../src/components/chat-ui/ChatInput.tsx", import.meta.url), "utf8");
  const list = await readFile(new URL("../src/components/chat-ui/MessageList.tsx", import.meta.url), "utf8");
  const server = await readFile(new URL("../src/lib/multimodal.ts", import.meta.url), "utf8");
  check("封装了语音识别", speech.includes("SpeechRecognition"));
  check("封装了语音朗读", speech.includes("speechSynthesis"));
  check("输入框支持粘贴与拖拽图片", input.includes("onPaste") && input.includes("onDrop"));
  check("消息气泡提供朗读入口", list.includes("朗读"));
  check("服务端校验文件头", server.includes("hasMatchingMagic"));
}

console.log(`\n通过 ${passed} 项，失败 ${failed} 项`);
if (failed > 0) process.exit(1);
