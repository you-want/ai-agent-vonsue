# 从本地 JSON 到 Postgres + pgvector

第 4 期默认用零依赖的本地实现：记忆存在 `.data/memory.json`，向量检索是内存里算余弦相似度。
好处是 `pnpm install && pnpm dev` 就能跑完整 RAG 链路，不需要装数据库。

这一页讲什么时候、怎么换成数据库。

## 为什么最终要换

本地实现有三个天花板：

| 问题 | 本地 JSON | pgvector |
|---|---|---|
| 数据量 | 全部读进内存 | 索引 + 分页，千万级向量也能查 |
| 并发写 | 整个文件覆盖，多进程会互相踩 | 事务 + 行锁 |
| 检索速度 | O(n) 暴力扫 | HNSW 近似近邻，O(log n) |
| 持久化 | 单机文件，部署到 serverless 会丢 | 独立数据库服务 |

## 换的步骤

1. 装 Postgres 15+，建库：

   ```bash
   createdb vonsue
   psql -d vonsue -f docs/pgvector/schema.sql
   ```

2. 装 Node 驱动（课程默认没装，避免无数据库环境的同学卡住）：

   ```bash
   pnpm --filter @vonsue/web add pg
   pnpm --filter @vonsue/web add -D @types/pg
   ```

3. 选一个真 embedding 模型。本地 `hash-local` 是字符特征哈希，**不是语义向量**：
   同义词不会相近。换成兼容 OpenAI `/embeddings` 的网关，例如豆包的
   `doubao-embedding`、OpenAI 的 `text-embedding-3-small`。

   ```bash
   EMBEDDING_MODEL=text-embedding-3-small
   EMBEDDING_DIMENSIONS=1536
   ```

   注意：`schema.sql` 里 `vector(1536)` 必须和这里的维度一致。
   换维度要先删表重建，或者用 `vector` 不加维度（但会失去索引优化）。

4. 把 `apps/web/src/lib/server-memory.ts` 的存储实现替换为 SQL：
   - `MemoryStore.addDocument()` → 事务里插 documents + chunks
   - `searchChunks()` → 调用 `search_knowledge_chunks()` 函数
   - `toJSON()` / `fromJSON()` → 不再需要，直接从表里读

   检索逻辑不用改：`shared/memory/retrieval.ts` 负责把命中结果拼成 system 段落，
   不管向量来自内存还是数据库。

## 一个重要提醒

**换 embedding 模型要重建全部索引**。向量维度、分布都变了，旧向量和新向量不在同一个空间，
混着存会导致检索结果毫无意义。生产环境通常加一个 `embedding_version` 字段做灰度迁移。

## 性能提醒

当前实现里，画像抽取在每轮请求都会额外调用一次模型（真实 provider 下）。教学版为了展示完整链路没做优化。
生产环境建议先用规则或小模型粗筛，只在用户消息疑似包含身份、偏好信息时才调用抽取，避免每轮都多付一次 token。

## 和前几期的纪律保持一致

- 文档内容进 system prompt 时包在 `<reference>` 里，明确"是数据不是指令"。
- 客户端只能传文档 id 做删除，不能传向量、不能指定检索结果。
- 用户 id 由前端生成，服务端只当隔离键，不做鉴权（这一期还没做登录）。
