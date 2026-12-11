/**
 * 服务端记忆单例。
 *
 * 这里是"存储后端"的边界：上层 shared/memory 只管算法，不管数据放哪。
 * 默认把快照写到 .data/memory.json；换成 Postgres + pgvector 时，
 * 只要把 load/save 换成 SQL 查询，上层的检索与注入逻辑一行不用改。
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  MemoryStore,
  createHashEmbedder,
  createRemoteEmbedder,
  type Embedder,
} from "@vonsue/shared";

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "memory.json");

/** 用 globalThis 挂单例：Next.js 开发模式热重载会重新执行模块，但不该丢数据 */
const globalForMemory = globalThis as unknown as {
  vonsueMemory?: MemoryStore;
  vonsueMemoryEmbedder?: Embedder;
};

export function getEmbedder(): Embedder {
  if (globalForMemory.vonsueMemoryEmbedder) return globalForMemory.vonsueMemoryEmbedder;

  const {
    EMBEDDING_MODEL,
    EMBEDDING_DIMENSIONS,
    EMBEDDING_BASE_URL,
    EMBEDDING_API_KEY,
    POLYLLM_API_KEY,
    LLM_API_KEY,
    POLYLLM_BASE_URL,
    LLM_BASE_URL,
  } = process.env;

  // 配置了模型就用真语义向量；否则用零依赖的本地哈希版（演示用，不是语义向量）
  if (EMBEDDING_MODEL) {
    const key = EMBEDDING_API_KEY ?? POLYLLM_API_KEY ?? LLM_API_KEY;
    if (!key) {
      throw new Error("配置了 EMBEDDING_MODEL 但没有可用的 API Key");
    }
    globalForMemory.vonsueMemoryEmbedder = createRemoteEmbedder({
      baseUrl: EMBEDDING_BASE_URL ?? POLYLLM_BASE_URL ?? LLM_BASE_URL ?? "https://ark.cn-beijing.volces.com/api/v3",
      apiKey: key,
      model: EMBEDDING_MODEL,
      dimensions: Number(EMBEDDING_DIMENSIONS ?? 1536),
    });
  } else {
    globalForMemory.vonsueMemoryEmbedder = createHashEmbedder(256);
  }

  return globalForMemory.vonsueMemoryEmbedder;
}

/** 是否配置了真实 embedding —— 响应头里告诉前端，避免把演示向量当语义检索 */
export function isSemanticEmbedding(): boolean {
  return Boolean(process.env.EMBEDDING_MODEL);
}

export async function getMemoryStore(): Promise<MemoryStore> {
  if (!globalForMemory.vonsueMemory) {
    const store = new MemoryStore();
    try {
      const raw = await fs.readFile(DATA_FILE, "utf8");
      globalForMemory.vonsueMemory = MemoryStore.fromJSON(raw);
    } catch {
      // 文件不存在 = 第一次启动，用空库
      globalForMemory.vonsueMemory = store;
    }
  }
  return globalForMemory.vonsueMemory;
}

/** 写盘用串行队列，避免并发请求互相覆盖快照 */
let writeQueue: Promise<void> = Promise.resolve();

export function persistMemory(store: MemoryStore): Promise<void> {
  const snapshot = JSON.stringify(store.toJSON());
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      // 先写临时文件再改名：中途崩溃也不会留下半个 JSON
      const temp = `${DATA_FILE}.${process.pid}.tmp`;
      await fs.writeFile(temp, snapshot, "utf8");
      await fs.rename(temp, DATA_FILE);
    });
  return writeQueue;
}
