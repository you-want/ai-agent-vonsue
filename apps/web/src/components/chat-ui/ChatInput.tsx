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
  ActivityIcon,
  BrainIcon,
  BranchIcon,
  ChatIcon,
  ChevronDownIcon,
  CloseIcon,
  EyeIcon,
  FolderIcon,
  ImageIcon,
  MicIcon,
  MoreIcon,
  PlugIcon,
  PlusIcon,
  SendIcon,
  SparkleIcon,
  WrenchIcon,
} from "./icons";
import { SKILLS } from "./constants";
import { ToggleChip, ToolButton } from "./ui";

/** network 多为临时抖动，自动重试两次仍失败再报错；成本很低 */
const SPEECH_MAX_RETRIES = 2;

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
  enableDelegation,
  onToggleDelegation,
  attachments,
  onAttachmentsChange,
  knowledgeOpen,
  onToggleKnowledge,
  mcpOpen,
  onToggleMcp,
  traceOpen,
  onToggleTrace,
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
  enableDelegation: boolean;
  onToggleDelegation: () => void;
  attachments: ImageAttachment[];
  onAttachmentsChange: (files: ImageAttachment[]) => void;
  knowledgeOpen: boolean;
  onToggleKnowledge: () => void;
  mcpOpen: boolean;
  onToggleMcp: () => void;
  traceOpen: boolean;
  onToggleTrace: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);
  const [listening, setListening] = useState(false);
  const [fileError, setFileError] = useState("");
  const [speechError, setSpeechError] = useState("");

  useEffect(() => {
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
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

  function startSpeech() {
    if (!canUseSpeechInput()) {
      setSpeechError("当前浏览器不支持语音输入，或页面不是 HTTPS / localhost。建议换 Edge 或 Safari，也可以直接打字。");
      setListening(false);
      return;
    }
    const recognition = createSpeechRecognition();
    if (!recognition) {
      setSpeechError("浏览器没有提供语音识别接口");
      setListening(false);
      return;
    }
    recognition.lang = "zh-CN";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (!transcript) return;
      onInputChange(input ? `${input} ${transcript}` : transcript);
      retryCountRef.current = 0;
    };
    recognition.onerror = (event) => {
      // network 多半是临时抖动：重试几次再放弃，用户几乎无感
      if (event.error === "network" && retryCountRef.current < SPEECH_MAX_RETRIES) {
        retryCountRef.current += 1;
        // onend 随后会触发，别在这一轮把 listening 关掉，避免界面闪烁
        recognitionRef.current = null;
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          startSpeech();
        }, 400 * retryCountRef.current);
        return;
      }
      setSpeechError(describeSpeechError(event.error));
      setListening(false);
      recognitionRef.current = null;
    };
    recognition.onend = () => {
      // 重试场景下 recognitionRef 已被置空，不要覆盖新的一轮状态
      if (recognitionRef.current === recognition) {
        setListening(false);
        recognitionRef.current = null;
      }
    };
    recognitionRef.current = recognition;
    setSpeechError("");
    setListening(true);
    recognition.start();
  }

  function toggleSpeech() {
    if (listening) {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      retryCountRef.current = 0;
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    retryCountRef.current = 0;
    startSpeech();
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
        <div className="mb-1 flex items-start gap-2 px-1">
          <p className="flex-1 text-[11px] leading-4 text-[#B4553D]">
            {fileError || speechError}
          </p>
          {speechError && !fileError && (
            <button
              onClick={toggleSpeech}
              className="shrink-0 whitespace-nowrap rounded-full border border-[#e8d3c8] px-2.5 py-0.5 text-[11px] text-[#B4553D] transition-colors hover:bg-[#FBECE8]"
            >
              重试
            </button>
          )}
        </div>
      )}

      {/* 底部工具条：技能行可横向滚动，能力开关与操作按钮固定在下方一行，互不挤占 */}
      <div className="mt-1 border-t border-[#f2f2f2] pt-2">
        <div className="no-scrollbar -mx-1 flex items-center gap-0.5 overflow-x-auto px-1 text-[12px] text-[#555]">
          <button
            onClick={onToggleKnowledge}
            title="第 4 期：管理知识库文档"
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[#f2f2f2] ${
              knowledgeOpen ? "bg-[#FBF3E2] text-[#8A6A22]" : "text-[#666]"
            }`}
          >
            <PlusIcon />
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            disabled={!enableVision}
            title={enableVision ? "第 5 期：添加图片（最多 3 张）" : "请先打开识图开关"}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#666] transition-colors hover:bg-[#f2f2f2] disabled:text-[#ccc]"
          >
            <ImageIcon />
          </button>
          <button
            onClick={onToggleMcp}
            title="第 6 期：挂载 / 卸载外部 MCP Server"
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[#f2f2f2] ${
              mcpOpen ? "bg-[#FBF3E2] text-[#8A6A22]" : "text-[#666]"
            }`}
          >
            <PlugIcon />
          </button>
          <button
            onClick={onToggleTrace}
            title="第 8 期：查看 Trace 瀑布图与 token 成本"
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[#f2f2f2] ${
              traceOpen ? "bg-[#FBF3E2] text-[#8A6A22]" : "text-[#666]"
            }`}
          >
            <ActivityIcon />
          </button>
          <span className="mx-1 h-4 w-px shrink-0 bg-[#eaeaea]" />
          <ToolButton label="对话" icon={<ChatIcon />} trailing />
          <ToolButton label="项目" icon={<FolderIcon />} trailing />
          {SKILLS.map((skill) => (
            <ToolButton
              key={skill}
              label={skill}
              icon={<SparkleIcon />}
              onClick={() => onInputChange(`帮我${skill}：`)}
            />
          ))}
          <ToolButton label="更多技能" icon={<MoreIcon />} trailing />
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ToggleChip
              icon={<EyeIcon />}
              label={`识图${enableVision ? "开" : "关"}`}
              active={enableVision}
              onClick={onToggleVision}
              title="第 5 期：关闭后图片不会发给模型"
            />
            <ToggleChip
              icon={<BrainIcon />}
              label={`记忆${enableMemory ? "开" : "关"}`}
              active={enableMemory}
              onClick={onToggleMemory}
              title="第 4 期：历史摘要 / 用户画像 / 知识库检索"
            />
            <ToggleChip
              icon={<WrenchIcon />}
              label={`工具${enableTools ? "开" : "关"}`}
              active={enableTools}
              onClick={onToggleTools}
              title="第 3 期：关闭后望叙只能凭已有知识回答"
            />
            <ToggleChip
              icon={<BranchIcon />}
              label={`协作${enableDelegation ? "开" : "关"}`}
              active={enableDelegation}
              disabled={!enableTools}
              onClick={onToggleDelegation}
              title="第 7 期：主 Agent 拆任务给子 Agent 并行处理（需先打开工具）"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={onToggleThinking}
              title="切换快速 / 深度思考模式"
              className="flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1.5 text-[12px] text-[#555] transition-colors hover:bg-[#f2f2f2]"
            >
              {enableThinking ? "深度思考" : "快速"}
              <ChevronDownIcon />
            </button>
            <button
              onClick={toggleSpeech}
              title={listening ? "停止语音输入" : "语音输入（Web Speech API）"}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[#f2f2f2] ${
                listening ? "bg-[#FBECE8] text-[#B4553D]" : "text-[#555]"
              }`}
            >
              <MicIcon />
            </button>
            {thinking ? (
              <button
                onClick={onStop}
                className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#D9A441] px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-[#c79536]"
              >
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-white" />
                停止
              </button>
            ) : (
              <button
                onClick={() => onSend(input)}
                disabled={!canSend}
                title="发送"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#111] text-white transition-colors hover:bg-black disabled:bg-[#e5e5e5] disabled:hover:bg-[#e5e5e5]"
              >
                <SendIcon />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
