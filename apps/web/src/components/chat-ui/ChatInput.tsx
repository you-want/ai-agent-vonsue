"use client";

import { useEffect, useRef, useState } from "react";
import {
  formatImageSize,
  MAX_IMAGES_PER_MESSAGE,
  type ImageAttachment,
} from "@vonsue/shared";
import { filesToAttachments } from "../../lib/image";
import {
  canUseSpeechInput,
  createSpeechRecognition,
  describeSpeechError,
  stopSpeaking,
  type SpeechRecognitionLike,
} from "../../lib/speech";
import {
  ChevronDownIcon,
  CloseIcon,
  ImageIcon,
  MicIcon,
  PlusIcon,
  SendIcon,
} from "./icons";
import { SKILLS } from "./constants";
import { ToolButton } from "./ui";

export function ChatInput({
  input,
  onInputChange,
  onSend,
  thinking,
  onStop,
  enableThinking,
  onToggleThinking,
  enableTools,
  onToggleTools,
  enableMemory,
  onToggleMemory,
  enableVision,
  onToggleVision,
  attachments,
  onAttachmentsChange,
  knowledgeOpen,
  onToggleKnowledge,
}: {
  input: string;
  onInputChange: (value: string) => void;
  onSend: (text: string) => void;
  thinking: boolean;
  onStop: () => void;
  enableThinking: boolean;
  onToggleThinking: () => void;
  enableTools: boolean;
  onToggleTools: () => void;
  enableMemory: boolean;
  onToggleMemory: () => void;
  enableVision: boolean;
  onToggleVision: () => void;
  attachments: ImageAttachment[];
  onAttachmentsChange: (files: ImageAttachment[]) => void;
  knowledgeOpen: boolean;
  onToggleKnowledge: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [listening, setListening] = useState(false);
  const [fileError, setFileError] = useState("");
  const [speechError, setSpeechError] = useState("");

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      stopSpeaking();
    };
  }, []);

  async function addFiles(files: File[]) {
    try {
      const next = await filesToAttachments(files);
      const merged = [...attachments, ...next].slice(0, MAX_IMAGES_PER_MESSAGE);
      onAttachmentsChange(merged);
      setFileError("");
    } catch (error) {
      setFileError((error as Error).message);
    }
  }

  function toggleSpeech() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    if (!canUseSpeechInput()) {
      setSpeechError("当前浏览器不支持语音输入，或页面不是 HTTPS / localhost。可以改用 Chrome 或 Edge。");
      return;
    }
    const recognition = createSpeechRecognition();
    if (!recognition) {
      setSpeechError("浏览器没有提供语音识别接口");
      return;
    }
    recognition.lang = "zh-CN";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (!transcript) return;
      onInputChange(input ? `${input} ${transcript}` : transcript);
    };
    recognition.onerror = (event) => {
      setSpeechError(describeSpeechError(event.error));
      setListening(false);
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    setSpeechError("");
    setListening(true);
    recognition.start();
  }

  const canSend = Boolean(input.trim()) || attachments.length > 0;

  return (
    <div
      className="mx-auto max-w-[860px] rounded-[20px] border border-[#e8e8e8] bg-white px-4 pb-3 pt-3 shadow-[0_2px_14px_rgba(0,0,0,0.04)] focus-within:border-[#d0d0d0]"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void addFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        className="hidden"
        onChange={(event) => {
          void addFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />

      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {attachments.map((attachment, index) => (
            <div
              key={`${attachment.name}-${index}`}
              className="group relative h-16 w-20 overflow-hidden rounded-lg border border-[#e5e5e5]"
              title={`${attachment.name || "图片"} · ${formatImageSize(attachment.size)}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={attachment.dataUrl}
                alt={attachment.name || "待发送图片"}
                className="h-full w-full object-cover"
              />
              <button
                onClick={() =>
                  onAttachmentsChange(attachments.filter((_, i) => i !== index))
                }
                title="移除这张图"
                className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/60 text-white"
              >
                <CloseIcon />
              </button>
            </div>
          ))}
        </div>
      )}

      <textarea
        value={input}
        onChange={(event) => onInputChange(event.target.value)}
        onPaste={(event) => {
          const files = Array.from(event.clipboardData?.items ?? [])
            .filter((item) => item.kind === "file")
            .map((item) => item.getAsFile())
            .filter((file): file is File => Boolean(file));
          if (files.length > 0) {
            event.preventDefault();
            void addFiles(files);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            onSend(input);
          }
        }}
        rows={2}
        placeholder="发消息... 可以粘贴或拖入图片"
        className="min-h-[52px] w-full resize-none bg-transparent px-1 text-[14px] leading-6 outline-none placeholder:text-[#bbb]"
      />

      {(fileError || speechError) && (
        <p className="px-1 pb-1 text-[11px] text-[#B4553D]">
          {fileError || speechError}
        </p>
      )}

      <div className="flex items-center gap-1 text-[12px] text-[#555]">
        <button
          onClick={onToggleKnowledge}
          title="第 4 期：管理知识库文档"
          className={`flex h-7 w-7 items-center justify-center rounded-md hover:bg-[#f5f5f5] ${
            knowledgeOpen ? "text-[#8A6A22]" : ""
          }`}
        >
          <PlusIcon />
        </button>
        <button
          onClick={() => fileRef.current?.click()}
          disabled={!enableVision}
          title={enableVision ? "第 5 期：添加图片（最多 3 张）" : "请先打开识图开关"}
          className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[#f5f5f5] disabled:text-[#ccc]"
        >
          <ImageIcon />
        </button>
        <ToolButton label="对话" trailing />
        <ToolButton label="项目" trailing />
        {SKILLS.map((skill) => (
          <ToolButton
            key={skill}
            label={skill}
            onClick={() => onInputChange(`帮我${skill}：`)}
          />
        ))}
        <ToolButton label="更多技能" trailing />

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={onToggleVision}
            title="第 5 期：开关识图（关闭后图片不会发给模型）"
            className={`flex items-center gap-1 rounded-md px-2 py-1 hover:bg-[#f5f5f5] ${
              enableVision ? "text-[#8A6A22]" : "text-[#999]"
            }`}
          >
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                enableVision ? "bg-[#D9A441]" : "bg-[#ccc]"
              }`}
            />
            识图{enableVision ? "开" : "关"}
          </button>
          <button
            onClick={onToggleMemory}
            title="第 4 期：开关记忆（历史摘要 / 用户画像 / 知识库检索）"
            className={`flex items-center gap-1 rounded-md px-2 py-1 hover:bg-[#f5f5f5] ${
              enableMemory ? "text-[#8A6A22]" : "text-[#999]"
            }`}
          >
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                enableMemory ? "bg-[#D9A441]" : "bg-[#ccc]"
              }`}
            />
            记忆{enableMemory ? "开" : "关"}
          </button>
          <button
            onClick={onToggleTools}
            title="第 3 期：开关工具调用（关闭后望叙只能凭已有知识回答）"
            className={`flex items-center gap-1 rounded-md px-2 py-1 hover:bg-[#f5f5f5] ${
              enableTools ? "text-[#8A6A22]" : "text-[#999]"
            }`}
          >
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                enableTools ? "bg-[#D9A441]" : "bg-[#ccc]"
              }`}
            />
            工具{enableTools ? "开" : "关"}
          </button>
          <button
            onClick={onToggleThinking}
            title="切换快速 / 深度思考模式"
            className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-[#f5f5f5]"
          >
            {enableThinking ? "深度思考" : "快速"}
            <ChevronDownIcon />
          </button>
          <button
            onClick={toggleSpeech}
            title={listening ? "停止语音输入" : "语音输入（Web Speech API）"}
            className={`flex h-7 w-7 items-center justify-center rounded-md hover:bg-[#f5f5f5] ${
              listening ? "bg-[#FBECE8] text-[#B4553D]" : ""
            }`}
          >
            <MicIcon />
          </button>
          {thinking ? (
            <button
              onClick={onStop}
              className="rounded-full bg-[#111] px-4 py-1.5 text-[12px] text-white"
            >
              停止
            </button>
          ) : (
            <button
              onClick={() => onSend(input)}
              disabled={!canSend}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#111] text-white disabled:bg-[#e5e5e5]"
            >
              <SendIcon />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
