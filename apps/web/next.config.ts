import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // shared 包直接以 TS 源码形式被引用，需要 Next 编译
  transpilePackages: ["@vonsue/shared"],
  // 关掉 Next 水印相关（保持界面干净）
  devIndicators: false,
};

export default nextConfig;
