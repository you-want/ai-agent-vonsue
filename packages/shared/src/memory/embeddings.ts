/**
 * Embedding：把文本变成一组数字（向量）。
 *
 * 为什么向量能用来检索？因为"意思相近"的文本，在向量空间里距离也近。
 * 于是"找相关资料"就变成"找距离最近的向量"——一个纯数学问题。
 *
 * 两种实现：
 *  - createHashEmbedder()   零依赖、确定性的演示实现。它是字符级特征的词袋哈希，
 *    **不是语义向量**：同义词不会相近，但字面重合能命中。课程演示够用，
 *    真实业务必须换模型。
 *  - createRemoteEmbedder() 走 OpenAI 兼容的 /embeddings 接口，是真语义向量。
 *    任何兼容该协议的网关（豆包 / DeepSeek / OpenAI）都能用。
 */

export interface Embedder {
  readonly name: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}

/* ---------------- 演示用：字符特征哈希 ---------------- */

function fnv1a(text: string, seed = 0x811c9dc5): number {
  let hash = seed;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * 取字符 unigram + bigram 作为特征。
 * 中文没有空格分词，用 bigram 能在不引入分词库的情况下保留一点局部语义。
 */
function features(text: string): string[] {
  const clean = text.toLowerCase().replace(/\s+/g, "");
  const out: string[] = [];
  for (let i = 0; i < clean.length; i++) {
    out.push(clean[i]);
    if (i + 1 < clean.length) out.push(clean.slice(i, i + 2));
  }
  return out;
}

export function createHashEmbedder(dimensions = 256): Embedder {
  return {
    name: "hash-local",
    dimensions,

    async embed(texts: string[]): Promise<number[][]> {
      return texts.map((text) => {
        const vector = new Array<number>(dimensions).fill(0);
        for (const feature of features(text)) {
          // 双哈希：一个定位，一个决定符号，减少碰撞后互相抵消
          const bucket = fnv1a(feature) % dimensions;
          const sign = fnv1a(feature, 0x9e3779b9) % 2 === 0 ? 1 : -1;
          vector[bucket] += sign;
        }
        return normalize(vector);
      });
    },
  };
}

/* ---------------- 真实语义向量：OpenAI 兼容 /embeddings ---------------- */

export interface RemoteEmbedderOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 模型的向量维度。不同模型不一样，必须和库里已存向量一致 */
  dimensions: number;
}

export function createRemoteEmbedder(options: RemoteEmbedderOptions): Embedder {
  const base = options.baseUrl.replace(/\/+$/, "");
  return {
    name: `remote:${options.model}`,
    dimensions: options.dimensions,

    async embed(texts: string[]): Promise<number[][]> {
      if (texts.length === 0) return [];
      const response = await fetch(`${base}/embeddings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${options.apiKey}`,
        },
        body: JSON.stringify({
          model: options.model,
          input: texts,
          dimensions: options.dimensions,
        }),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(
          `Embedding 请求失败 (${response.status})：${detail.slice(0, 200)}`
        );
      }
      const payload = (await response.json()) as {
        data?: Array<{ index: number; embedding: number[] }>;
      };
      const rows = payload.data;
      if (!Array.isArray(rows) || rows.length !== texts.length) {
        throw new Error("Embedding 返回数量与输入不一致");
      }
      // 网关不保证按输入顺序返回，按 index 排回去——和第 3 期流式分片同一个思路
      return rows
        .slice()
        .sort((a, b) => a.index - b.index)
        .map((row) => normalize(row.embedding));
    },
  };
}

/* ---------------- 向量运算 ---------------- */

export function normalize(vector: number[]): number[] {
  let sum = 0;
  for (const value of vector) sum += value * value;
  if (sum === 0) return vector;
  const length = Math.sqrt(sum);
  return vector.map((value) => value / length);
}

/** 两个已归一化向量的余弦相似度。未归一化也能算，只是分母不能省 */
export function cosineSimilarity(a: number[], b: number[]): number {
  const size = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < size; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
