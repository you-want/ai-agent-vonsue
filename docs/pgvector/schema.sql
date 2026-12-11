-- 望叙 Vonsue · 第 4 期：记忆与知识库
-- Postgres + pgvector 建表脚本
--
-- 用法：
--   createdb vonsue
--   psql -d vonsue -f docs/pgvector/schema.sql
--
-- 这份脚本和 packages/shared/src/memory/ 的本地 MemoryStore 一一对应：
-- 本地版存 JSON 文件，pgvector 版存表；检索逻辑（余弦相似度）两边一致。

CREATE EXTENSION IF NOT EXISTS vector;

-- 1) 知识文档：一张文档一行
CREATE TABLE IF NOT EXISTS knowledge_documents (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  content     TEXT NOT NULL,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2) 文档切片：向量存在这里
--    向量维度必须和 Embedder 的 dimensions 一致。
--    这里用 1536 维（OpenAI text-embedding-3-small 的默认维度）。
--    如果改用本地 hash embedder（256 维），把下面改成 vector(256)。
CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id             TEXT PRIMARY KEY,
  document_id    TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  document_title TEXT NOT NULL,
  chunk_index    INTEGER NOT NULL,
  content        TEXT NOT NULL,
  embedding      vector(1536) NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3) HNSW 索引：近邻检索的核心。
--    vector_cosine_ops 对应余弦距离，和 shared 层的 cosineSimilarity 对齐。
--    没有索引时是暴力扫描，数据一多就慢；HNSW 用空间换时间。
CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_idx
  ON knowledge_chunks
  USING hnsw (embedding vector_cosine_ops);

-- 4) 用户画像：每个用户一行，facts 用 jsonb 存结构化字段
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id            TEXT PRIMARY KEY,
  facts              JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_message_count INTEGER NOT NULL DEFAULT 0,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5) 会话摘要：每个会话一行
CREATE TABLE IF NOT EXISTS conversation_summaries (
  session_id      TEXT PRIMARY KEY,
  summary_text    TEXT NOT NULL,
  covered_count   INTEGER NOT NULL DEFAULT 0,
  last_message_id TEXT,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6) 检索函数：返回最相似的 top_k 个切片
--    <=> 是 pgvector 的余弦距离操作符，距离越小越相似，所以 1 - 距离 = 相似度。
CREATE OR REPLACE FUNCTION search_knowledge_chunks(
  query_embedding vector(1536),
  match_count     INT DEFAULT 3,
  min_similarity  FLOAT DEFAULT 0.05
)
RETURNS TABLE (
  chunk_id       TEXT,
  document_id    TEXT,
  document_title TEXT,
  chunk_index    INTEGER,
  content        TEXT,
  similarity     FLOAT
)
LANGUAGE sql STABLE AS $$
  SELECT
    c.id,
    c.document_id,
    c.document_title,
    c.chunk_index,
    c.content,
    1 - (c.embedding <=> query_embedding) AS similarity
  FROM knowledge_chunks c
  WHERE 1 - (c.embedding <=> query_embedding) >= min_similarity
  ORDER BY c.embedding <=> query_embedding
  LIMIT match_count;
$$;

-- 7) 验证：插入两条向量看看检索是否能跑
--    SELECT * FROM search_knowledge_chunks('[1,0,0,...]'::vector, 3);
