/**
 * 知识库 API：上传文档 / 列表 / 删除。
 *
 * 安全边界：
 *  - 客户端只能传纯文本和标题，不能传向量、不能指定切片方式。
 *  - 删除只接受文档 id（服务端生成的 UUID），不存在则 404。
 *  - 文档内容会进 system prompt，所以检索时一律包 <reference> 当数据处理（见 retrieval.ts）。
 */
import { getEmbedder, getMemoryStore, isSemanticEmbedding, persistMemory } from "../../../lib/server-memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TITLE = 100;
const MAX_CONTENT = 200_000;

export async function GET() {
  const store = await getMemoryStore();
  return Response.json({
    documents: store.listDocuments(),
    stats: store.stats(),
    embedding: isSemanticEmbedding() ? "semantic" : "hash-local",
  });
}

export async function POST(request: Request) {
  let body: { title?: unknown; content?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "请求体不是合法的 JSON" }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const content = typeof body.content === "string" ? body.content.trim() : "";

  if (!title) return Response.json({ error: "请提供文档标题" }, { status: 400 });
  if (!content) return Response.json({ error: "文档内容不能为空" }, { status: 400 });
  if (title.length > MAX_TITLE) {
    return Response.json({ error: `标题不能超过 ${MAX_TITLE} 字` }, { status: 400 });
  }
  if (content.length > MAX_CONTENT) {
    return Response.json({ error: `文档不能超过 ${MAX_CONTENT} 字` }, { status: 400 });
  }

  try {
    const store = await getMemoryStore();
    const embedder = getEmbedder();
    const document = await store.addDocument(title, content, embedder);
    await persistMemory(store);

    return Response.json({
      document: { ...document, content: undefined },
      stats: store.stats(),
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "文档入库失败" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "缺少文档 id" }, { status: 400 });

  const store = await getMemoryStore();
  if (!store.deleteDocument(id)) {
    return Response.json({ error: "文档不存在" }, { status: 404 });
  }
  await persistMemory(store);
  return Response.json({ ok: true, stats: store.stats() });
}
