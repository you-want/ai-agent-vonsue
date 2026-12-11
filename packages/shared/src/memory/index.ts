/**
 * 第 4 期 · 记忆与知识库 统一出口
 */

export {
  createHashEmbedder,
  createRemoteEmbedder,
  cosineSimilarity,
  normalize,
  type Embedder,
  type RemoteEmbedderOptions,
} from "./embeddings";
export { chunkText, normalizeDocument, type Chunk, type ChunkOptions } from "./chunking";
export {
  shouldCompact,
  splitForCompaction,
  estimateSize,
  buildCompactionPrompt,
  mockSummarize,
  summarizeConversation,
  buildMemorySystemSection,
  DEFAULT_COMPACTION,
  type CompactionOptions,
} from "./short-term";
export {
  PROFILE_FIELDS,
  extractProfileFacts,
  extractProfile,
  buildProfilePrompt,
  parseProfileJson,
  mergeProfile,
  emptyProfile,
  type ProfileField,
} from "./profile";
export {
  searchChunks,
  formatReferences,
  buildReferenceSystemSection,
  toCitationViews,
  type SearchOptions,
  type CitationView,
} from "./retrieval";
export { MemoryStore } from "./store";
export {
  emptySnapshot,
  type UserProfile,
  type ConversationSummary,
  type KnowledgeDocument,
  type DocumentChunk,
  type RetrievalHit,
  type MemorySnapshot,
} from "./types";
