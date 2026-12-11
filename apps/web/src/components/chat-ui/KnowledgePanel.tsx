"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CitationView } from "@vonsue/shared";

interface DocumentMeta {
  id: string;
  title: string;
  chunkCount: number;
  createdAt: number;
}

interface Stats {
  documents: number;
  chunks: number;
  users: number;
  summaries: number;
}

/**
 * 知识库面板：上传纯文本 / Markdown 文档，查看切片数，删除。
 * 客户端只传标题和正文，向量化与切片全在服务端——和第 3 期工具调用同一条纪律。
 */
export function KnowledgePanel({
  open,
  onClose,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  onChange?: () => void;
}) {
  const [documents, setDocuments] = useState<DocumentMeta[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [embedding, setEmbedding] = useState("hash-local");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/knowledge");
      if (!response.ok) return;
      const data = (await response.json()) as {
        documents: DocumentMeta[];
        stats: Stats;
        embedding: string;
      };
      setDocuments(data.documents);
      setStats(data.stats);
      setEmbedding(data.embedding);
    } catch {
      // 面板只是辅助功能，加载失败不打断对话
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    // 延一个微任务：React 19 不允许在 effect 同步阶段直接 setState
    const handle = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(handle);
  }, [open, refresh]);

  async function upload() {
    if (!title.trim() || !content.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, content }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "上传失败");
      setTitle("");
      setContent("");
      await refresh();
      onChange?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    setError("");
    try {
      await fetch(`/api/knowledge?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await refresh();
      onChange?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function readFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setContent(String(reader.result ?? "").slice(0, 200_000));
      if (!title) setTitle(file.name.replace(/\.[^.]+$/, ""));
    };
    reader.readAsText(file);
  }

  if (!open) return null;

  return (
    <div className="absolute bottom-[calc(100%+8px)] left-0 z-30 w-[min(560px,calc(100vw-32px))] rounded-xl border border-[#e8e8e8] bg-white p-4 shadow-[0_10px_40px_rgba(0,0,0,0.12)]">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-[14px] font-medium">知识库 · 第 4 期</h3>
          <p className="mt-0.5 text-[11px] text-[#999]">
            {embedding === "semantic" ? "语义向量（已配置 Embedding 模型）" : "本地哈希向量（演示用，非语义）"}
            {stats && ` · ${stats.documents} 篇文档 / ${stats.chunks} 个切片`}
          </p>
        </div>
        <button onClick={onClose} className="text-[18px] leading-none text-[#999] hover:text-black">
          ×
        </button>
      </div>

      <div className="space-y-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="文档标题，例如：望叙产品说明"
          className="w-full rounded-lg border border-[#e8e8e8] px-3 py-2 text-[13px] outline-none focus:border-[#d0d0d0]"
        />
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={5}
          placeholder="粘贴文本，或点下方「选择文件」读取 .txt / .md"
          className="w-full resize-y rounded-lg border border-[#e8e8e8] px-3 py-2 text-[12px] leading-5 outline-none focus:border-[#d0d0d0]"
        />
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.md,.markdown,text/plain,text/markdown"
            className="hidden"
            onChange={(e) => readFile(e.target.files?.[0])}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="rounded-lg border border-[#e8e8e8] px-3 py-1.5 text-[12px] text-[#555] hover:bg-[#fafafa]"
          >
            选择文件
          </button>
          <span className="text-[11px] text-[#aaa]">{content.length} 字</span>
          <button
            onClick={() => void upload()}
            disabled={busy || !title.trim() || !content.trim()}
            className="ml-auto rounded-lg bg-[#111] px-4 py-1.5 text-[12px] text-white disabled:bg-[#e5e5e5]"
          >
            {busy ? "处理中…" : "入库"}
          </button>
        </div>
        {error && <p className="text-[11px] text-[#c0392b]">{error}</p>}
      </div>

      <div className="mt-4 border-t border-[#f0f0f0] pt-3">
        <p className="mb-2 text-[11px] text-[#999]">已入库文档</p>
        {documents.length === 0 ? (
          <p className="text-[12px] text-[#bbb]">还没有文档。上传后，提问时会自动检索相关片段。</p>
        ) : (
          <ul className="max-h-40 space-y-1 overflow-y-auto">
            {documents.map((doc) => (
              <li
                key={doc.id}
                className="flex items-center gap-2 rounded-md bg-[#fafafa] px-3 py-2 text-[12px]"
              >
                <span className="min-w-0 flex-1 truncate">{doc.title}</span>
                <span className="shrink-0 text-[11px] text-[#aaa]">{doc.chunkCount} 片</span>
                <button
                  onClick={() => void remove(doc.id)}
                  disabled={busy}
                  className="shrink-0 text-[11px] text-[#c0392b] hover:underline"
                >
                  删除
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** 回答下方的引用来源卡片 */
export function CitationList({ citations }: { citations: CitationView[] }) {
  if (citations.length === 0) return null;
  return (
    <div className="mt-3 rounded-lg border border-[#eee] bg-[#fcfcfc] px-3 py-2">
      <p className="mb-1.5 text-[11px] text-[#999]">引用来源 · {citations.length} 条</p>
      <ul className="space-y-1.5">
        {citations.map((item, index) => (
          <li key={item.id} className="text-[11px] leading-5 text-[#666]">
            <span className="mr-1.5 rounded bg-[#f0e6cf] px-1.5 py-0.5 text-[#8A6A22]">
              [{index + 1}]
            </span>
            <span className="font-medium">{item.title}</span>
            <span className="ml-1 text-[#aaa]">第 {item.index + 1} 片 · {item.score}</span>
            <p className="mt-0.5 truncate text-[#999]">{item.excerpt}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
