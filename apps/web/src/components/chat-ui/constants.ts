import {
  listPersonaSummaries,
  type PersonaSummary,
} from "@vonsue/shared";

/** 第 2 期：人设预设列表。前端拿到的只有摘要，System Prompt 全文始终在服务端 */
export const PERSONAS: PersonaSummary[] = listPersonaSummaries();

export const RECOMMENDATIONS: Record<"对话" | "工作", string[]> = {
  对话: [
    "计算 (128+37)*2",
    "北京今天天气怎么样？",
    "什么是 AI Agent？查一下资料",
    "AI Agent 和聊天机器人有什么区别？",
  ],
  工作: [
    "帮我写一份本周工作总结",
    "把这段话改写成正式的邮件",
    "生成一份产品介绍 PPT 大纲",
    "帮我梳理这个项目的亮点",
  ],
};

export const SKILLS: string[] = [
  "PPT 生成",
  "图片生成",
  "帮我写作",
  "视频生成",
  "录音转写",
];

export const MODES = ["对话", "工作"] as const;
export type ChatMode = (typeof MODES)[number];
