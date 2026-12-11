/**
 * 第 4 期 · 记忆与知识库 —— 公共类型
 *
 * 三种"记忆"要分清，别混为一谈：
 *   1. 会话历史（上一期就有）：前端 localStorage 存的消息数组，是原始流水账。
 *   2. 短期记忆：把过长的流水账压成摘要，腾出上下文窗口给当前问题。
 *   3. 长期记忆：跨会话的结构化用户画像 + 向量化的知识文档。
 *
 * 模型本身没有记忆。以上全部由应用层保管，在请求时按需注入上下文。
 */

/** 用户画像：跨会话的结构化事实 */
export interface UserProfile {
  userId: string;
  /** 结构化事实。键是字段名（称呼 / 技术栈 / 当前项目…），值是内容 */
  facts: Record<string, string>;
  /** 从多少条用户消息里提取出来的 */
  sourceMessageCount: number;
  updatedAt: number;
}

/** 会话摘要：某一段历史的压缩结果 */
export interface ConversationSummary {
  sessionId: string;
  /** 压缩后的摘要文本 */
  text: string;
  /** 摘要覆盖了多少条原始消息 */
  coveredCount: number;
  /** 摘要覆盖到的最后一条消息 id，用于判断后续有没有新消息 */
  lastMessageId?: string;
  updatedAt: number;
}

/** 上传的原始文档 */
export interface KnowledgeDocument {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  chunkCount: number;
}

/** 切片 + 向量化之后的可检索单元 */
export interface DocumentChunk {
  id: string;
  documentId: string;
  documentTitle: string;
  /** 在原文中的序号，用于展示"第几片" */
  index: number;
  text: string;
  embedding: number[];
}

/** 一次检索命中 */
export interface RetrievalHit {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  index: number;
  text: string;
  /** 余弦相似度，范围 -1 ~ 1 */
  score: number;
}

/** 整个记忆库的快照，服务端序列化到磁盘就用这个结构 */
export interface MemorySnapshot {
  profiles: Record<string, UserProfile>;
  summaries: Record<string, ConversationSummary>;
  documents: KnowledgeDocument[];
  chunks: DocumentChunk[];
}

export function emptySnapshot(): MemorySnapshot {
  return { profiles: {}, summaries: {}, documents: [], chunks: [] };
}
