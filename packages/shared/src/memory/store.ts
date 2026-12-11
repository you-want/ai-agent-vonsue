/**
 * 记忆库的内存实现。
 *
 * 故意不碰 fs —— shared 要同时能在浏览器、Node、未来桌面端跑。
 * 持久化是应用层的责任：web 端把 toJSON() 写到 .data/memory.json，
 * 真实部署换成 Postgres + pgvector 也只是换一个存储后端。
 */
import { normalizeDocument, chunkText } from "./chunking";
import type { Embedder } from "./embeddings";
import { emptyProfile, mergeProfile } from "./profile";
import type {
  ConversationSummary,
  DocumentChunk,
  KnowledgeDocument,
  MemorySnapshot,
  UserProfile,
} from "./types";
import { emptySnapshot } from "./types";

export class MemoryStore {
  private snapshot: MemorySnapshot;

  constructor(snapshot?: MemorySnapshot) {
    this.snapshot = snapshot ?? emptySnapshot();
  }

  static fromJSON(raw: string | MemorySnapshot): MemoryStore {
    const data = typeof raw === "string" ? (JSON.parse(raw) as MemorySnapshot) : raw;
    return new MemoryStore({
      profiles: data.profiles ?? {},
      summaries: data.summaries ?? {},
      documents: data.documents ?? [],
      chunks: data.chunks ?? [],
    });
  }

  toJSON(): MemorySnapshot {
    return {
      profiles: { ...this.snapshot.profiles },
      summaries: { ...this.snapshot.summaries },
      documents: [...this.snapshot.documents],
      chunks: [...this.snapshot.chunks],
    };
  }

  /* ---------------- 用户画像 ---------------- */

  getProfile(userId: string): UserProfile | undefined {
    return this.snapshot.profiles[userId];
  }

  updateProfile(userId: string, facts: Record<string, string>): UserProfile {
    const profile = mergeProfile(this.snapshot.profiles[userId], facts, userId);
    this.snapshot.profiles[userId] = profile;
    return profile;
  }

  clearProfile(userId: string): boolean {
    if (!this.snapshot.profiles[userId]) return false;
    delete this.snapshot.profiles[userId];
    return true;
  }

  /* ---------------- 会话摘要 ---------------- */

  getSummary(sessionId: string): ConversationSummary | undefined {
    return this.snapshot.summaries[sessionId];
  }

  setSummary(summary: ConversationSummary): void {
    this.snapshot.summaries[summary.sessionId] = summary;
  }

  clearSummary(sessionId: string): void {
    delete this.snapshot.summaries[sessionId];
  }

  /* ---------------- 知识文档 ---------------- */

  async addDocument(
    title: string,
    content: string,
    embedder: Embedder
  ): Promise<KnowledgeDocument> {
    const clean = normalizeDocument(content);
    const chunks = chunkText(clean);
    if (chunks.length === 0) throw new Error("文档没有可索引的内容");

    const id = crypto.randomUUID();
    const createdAt = Date.now();
    const vectors = await embedder.embed(chunks.map((chunk) => chunk.text));

    const document: KnowledgeDocument = {
      id,
      title: title.trim().slice(0, 100) || "未命名文档",
      content: clean,
      createdAt,
      chunkCount: chunks.length,
    };
    const rows: DocumentChunk[] = chunks.map((chunk, i) => ({
      id: `${id}:${i}`,
      documentId: id,
      documentTitle: document.title,
      index: chunk.index,
      text: chunk.text,
      embedding: vectors[i],
    }));

    this.snapshot.documents.push(document);
    this.snapshot.chunks.push(...rows);
    return document;
  }

  deleteDocument(id: string): boolean {
    const before = this.snapshot.documents.length;
    this.snapshot.documents = this.snapshot.documents.filter((doc) => doc.id !== id);
    this.snapshot.chunks = this.snapshot.chunks.filter((chunk) => chunk.documentId !== id);
    return this.snapshot.documents.length < before;
  }

  listDocuments(): Array<Omit<KnowledgeDocument, "content">> {
    return this.snapshot.documents
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ content: _content, ...meta }) => meta);
  }

  getChunks(): DocumentChunk[] {
    return this.snapshot.chunks;
  }

  stats() {
    return {
      documents: this.snapshot.documents.length,
      chunks: this.snapshot.chunks.length,
      users: Object.keys(this.snapshot.profiles).length,
      summaries: Object.keys(this.snapshot.summaries).length,
    };
  }
}
