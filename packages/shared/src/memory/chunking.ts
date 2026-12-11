/**
 * 文档切片（Chunking）—— RAG 里最容易被低估的一步。
 *
 * 为什么不整篇塞进提示词？
 *   ① 上下文窗口有限，而且越长的上下文，中间部分越容易被模型忽略（lost in the middle）。
 *   ② 检索的最小单元必须够小：一整本书只有一个向量，什么问题都命中它，等于没检索。
 *
 * 切片策略：优先在段落边界切，段落太长再按句子切；相邻片保留 overlap，
 * 避免答案正好被切在边界上。
 */

export interface ChunkOptions {
  /** 每片目标上限（字符数） */
  maxChars?: number;
  /** 相邻片重叠字符数 */
  overlap?: number;
}

export interface Chunk {
  index: number;
  text: string;
}

const DEFAULT_MAX_CHARS = 500;
const DEFAULT_OVERLAP = 80;

/** 按段落 + 句子边界切，带重叠。返回空数组表示文档没有有效内容 */
export function chunkText(text: string, options: ChunkOptions = {}): Chunk[] {
  const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
  const overlap = Math.min(options.overlap ?? DEFAULT_OVERLAP, Math.floor(maxChars / 2));
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];

  // 1) 先按空行分段；没有空行的长文就整段进来，下一步再切
  const paragraphs = clean
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);

  // 2) 段落超过上限时，按句子边界二次切分
  const pieces: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= maxChars) {
      pieces.push(paragraph);
      continue;
    }
    const sentences = paragraph
      .split(/(?<=[。！？!?；;])\s*|\n+/u)
      .map((part) => part.trim())
      .filter(Boolean);
    let buffer = "";
    for (const sentence of sentences) {
      if (sentence.length > maxChars) {
        // 极端情况：一个句子就超长，只能硬切
        if (buffer) {
          pieces.push(buffer);
          buffer = "";
        }
        for (let i = 0; i < sentence.length; i += maxChars) {
          pieces.push(sentence.slice(i, i + maxChars));
        }
        continue;
      }
      if (buffer && buffer.length + sentence.length + 1 > maxChars) {
        pieces.push(buffer);
        buffer = sentence;
      } else {
        buffer = buffer ? `${buffer}${/\n$/.test(buffer) ? "" : " "}${sentence}` : sentence;
      }
    }
    if (buffer) pieces.push(buffer);
  }

  // 3) 合并小片段，避免一堆十几个字的碎片污染检索
  const merged: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (!current) {
      current = piece;
    } else if (current.length + piece.length + 1 <= maxChars) {
      current = `${current}\n${piece}`;
    } else {
      merged.push(current);
      current = piece;
    }
  }
  if (current) merged.push(current);

  // 4) 给每片尾部补上重叠内容：取上一片的结尾，拼在本片开头
  return merged.map((body, index) => {
    if (index === 0 || overlap <= 0) return { index, text: body };
    const tail = merged[index - 1].slice(-overlap);
    // 重叠部分前面加省略号，让模型知道这是衔接上文，不是原文重复
    return { index, text: `…${tail}\n${body}` };
  });
}

/** 入库前统一清洗：去掉不可见字符，限制单文档大小，防止一次上传撑爆内存 */
export function normalizeDocument(raw: string, maxChars = 200_000): string {
  const clean = raw
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (clean.length > maxChars) {
    throw new Error(`文档过长（${clean.length} 字），单次最多 ${maxChars} 字`);
  }
  return clean;
}
