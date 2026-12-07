/**
 * 第 3 期 · 工具调用（Function Calling）
 *
 * 这一层回答三个问题：
 *   1. 工具怎么描述给模型？—— JSON Schema（OpenAI / Anthropic / Gemini 都吃这套）
 *   2. 模型说"我要调用工具"时长什么样？—— ToolCall（name + arguments）
 *   3. 工具结果怎么回填？—— ToolResult（callId 对齐，模型才知道回应哪次调用）
 *
 * 设计纪律：**工具注册表只在服务端**。前端传过来的工具名一律不信任，
 * 只能传一个 enableTools 开关；具体有哪些工具、怎么执行，全在这一层。
 */

/** 极简 JSON Schema —— 够描述函数调用，不引入 ajv 这类依赖 */
export interface JsonSchema {
  type: "object";
  properties: Record<
    string,
    {
      type: "string" | "number" | "integer" | "boolean";
      description: string;
      enum?: string[];
    }
  >;
  required?: string[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: JsonSchema;
}

/** 模型发出的调用意图。id 用来把结果和这次调用对齐 */
export interface ToolCall {
  id: string;
  name: string;
  /** 模型给的是 JSON 字符串，解析失败时保留原文便于调试 */
  arguments: Record<string, unknown>;
  rawArguments?: string;
}

export interface ToolResult {
  callId: string;
  name: string;
  content: string;
  ok: boolean;
}

/** 前端展示用的精简视图（不暴露执行细节） */
export interface ToolCallView {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: string;
  ok?: boolean;
  status: "calling" | "done" | "error";
}

export type ToolExecutor = (
  args: Record<string, unknown>
) => Promise<string> | string;

interface RegisteredTool extends ToolDefinition {
  execute: ToolExecutor;
}

/* ---------------- 内置工具 ---------------- */

/** 安全计算器：只放行数字与四则运算符号，再用 Function 求值 */
function calculate(expr: string): string {
  const trimmed = expr.trim();
  if (!trimmed) throw new Error("表达式不能为空");
  if (!/^[0-9+\-*/().\s]+$/.test(trimmed)) {
    throw new Error("只支持数字和 + - * / ( ) 运算");
  }
  // eslint-disable-next-line no-new-func
  const value = Function(`"use strict"; return (${trimmed});`)() as unknown;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("表达式无法求值");
  }
  return String(Number(value.toFixed(10)));
}

/** 演示天气：按城市名做一个稳定的映射，保证课程录像可复现 */
function weather(city: string): string {
  const table: Record<string, { cond: string; temp: number }> = {
    北京: { cond: "晴", temp: 22 },
    上海: { cond: "多云", temp: 26 },
    深圳: { cond: "阵雨", temp: 29 },
    杭州: { cond: "阴", temp: 24 },
    成都: { cond: "小雨", temp: 21 },
  };
  const key = Object.keys(table).find(
    (name) => city.includes(name) || name.includes(city)
  );
  if (!key) {
    return `${city}：演示知识库里没有这座城市的天气数据，可配置真实天气 API。`;
  }
  const item = table[key];
  return `${key}：${item.cond}，${item.temp}°C（演示数据，非实时）`;
}

/** 演示搜索：本地知识库，命中关键词返回条目。真实版换成联网检索即可 */
function search(query: string): string {
  const docs: Array<{ keywords: string[]; text: string }> = [
    {
      keywords: ["agent", "智能体", "区别"],
      text: "AI Agent = 模型 + 工具 + 循环。它能自己决定何时调用工具，并根据结果继续推理；聊天机器人只做单轮文本生成。",
    },
    {
      keywords: ["function calling", "工具调用", "function"],
      text: "Function Calling 是模型输出结构化调用意图（函数名 + JSON 参数）的协议。执行工具、回填结果是应用层的职责，模型本身不执行代码。",
    },
    {
      keywords: ["望叙", "vonsue"],
      text: "望叙 Vonsue 是《从零手写一个 AI Agent》系列课程的示例项目：第 1 期流式对话，第 2 期人设与提示词，第 3 期工具调用。",
    },
    {
      keywords: ["sse", "流式"],
      text: "SSE（Server-Sent Events）用 text/event-stream 逐块推送数据。前端按空行切分事件、解析 data: 行，就能实现打字机效果。",
    },
  ];
  const q = query.toLowerCase();
  const hits = docs
    .filter((doc) => doc.keywords.some((word) => q.includes(word)))
    .slice(0, 3)
    .map((doc) => `· ${doc.text}`);
  return hits.length
    ? `检索到 ${hits.length} 条相关资料：\n${hits.join("\n")}`
    : `本地演示知识库没有命中「${query}」。真实版可接入联网搜索 API。`;
}

/* ---------------- 注册表 ---------------- */

const REGISTRY: Record<string, RegisteredTool> = {
  calculator: {
    name: "calculator",
    description: "计算数学表达式，支持加减乘除和括号。用于算术问题，避免模型心算出错。",
    parameters: {
      type: "object",
      properties: {
        expression: {
          type: "string",
          description: "待求值的数学表达式，例如 (128+37)*2",
        },
      },
      required: ["expression"],
    },
    execute: (args) => calculate(String(args.expression ?? "")),
  },
  get_weather: {
    name: "get_weather",
    description: "查询指定城市的当前天气。用于天气、气温相关问题。",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string", description: "城市名，例如 北京" },
      },
      required: ["city"],
    },
    execute: (args) => weather(String(args.city ?? "")),
  },
  search_knowledge: {
    name: "search_knowledge",
    description: "检索知识库回答事实性问题。用于模型不确定、需要查证的提问。",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "检索关键词或问题" },
      },
      required: ["query"],
    },
    execute: (args) => search(String(args.query ?? "")),
  },
};

export const MAX_AGENT_ROUNDS = 5;

/** 给模型看的工具清单（去掉 execute，避免函数体被序列化） */
export function listTools(): ToolDefinition[] {
  return Object.values(REGISTRY).map(({ name, description, parameters }) => ({
    name,
    description,
    parameters,
  }));
}

/** 前端展示用的工具摘要 */
export function listToolSummaries(): Array<{ name: string; description: string }> {
  return Object.values(REGISTRY).map(({ name, description }) => ({
    name,
    description,
  }));
}

export const DEFAULT_TOOLS_ENABLED = true;

/** 白名单校验：模型 hallucinate 出一个不存在的工具时，返回明确错误而不是崩溃 */
export function getTool(name: string): ToolDefinition | undefined {
  const tool = REGISTRY[name];
  if (!tool) return undefined;
  const { name: n, description, parameters } = tool;
  return { name: n, description, parameters };
}

/** 参数校验：只看 required 和基础类型，够挡住最常见的参数缺失/类型错 */
export function validateArguments(
  tool: ToolDefinition,
  args: Record<string, unknown>
): string | undefined {
  const { properties, required = [] } = tool.parameters;
  for (const key of required) {
    if (args[key] === undefined || args[key] === null || args[key] === "") {
      return `缺少必填参数：${key}`;
    }
  }
  for (const [key, schema] of Object.entries(properties)) {
    const value = args[key];
    if (value === undefined) continue;
    const actual = Array.isArray(value) ? "array" : typeof value;
    if (actual !== schema.type && !(schema.type === "integer" && actual === "number")) {
      return `参数 ${key} 应为 ${schema.type}，实际是 ${actual}`;
    }
    if (schema.enum && !schema.enum.includes(String(value))) {
      return `参数 ${key} 的取值必须是：${schema.enum.join(" / ")}`;
    }
  }
  return undefined;
}

/** 解析模型给的 arguments 字符串；模型偶尔会包 ```json 或给空串 */
export function parseToolArguments(raw: string | undefined): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // 落到下面，把原文留在 rawArguments 里便于排查
  }
  return {};
}

/** 执行工具：白名单 + 参数校验 + 错误统一转成文本回填给模型 */
export async function executeTool(call: ToolCall): Promise<ToolResult> {
  const registered = REGISTRY[call.name];
  if (!registered) {
    return {
      callId: call.id,
      name: call.name,
      content: `未知工具：${call.name}。可用工具：${Object.keys(REGISTRY).join(", ")}`,
      ok: false,
    };
  }

  const invalid = validateArguments(registered, call.arguments);
  if (invalid) {
    return { callId: call.id, name: call.name, content: invalid, ok: false };
  }

  try {
    const content = await registered.execute(call.arguments);
    return { callId: call.id, name: call.name, content, ok: true };
  } catch (error) {
    return {
      callId: call.id,
      name: call.name,
      content: `工具执行失败：${error instanceof Error ? error.message : String(error)}`,
      ok: false,
    };
  }
}
