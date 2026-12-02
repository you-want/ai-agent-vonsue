import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "望叙 Vonsue · 望察万象，叙明所知",
  description: "望叙（Vonsue）是一款自研 AI Agent，擅长多轮对话、知识库检索、长文本梳理与任务拆解。",
  icons: {
    icon: "/vonsue-icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-full antialiased">{children}</body>
    </html>
  );
}
