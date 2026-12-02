# 望叙 · 手机端（预留）

> 这个目录目前是占位。手机端计划在第 6 期（PWA）和第 7 期（Capacitor 上架）实现。

## 演进路线

1. **第 6 期 · PWA**：给 Web 加 manifest 与 service worker，手机浏览器「添加到主屏幕」即可全屏打开
2. **第 7 期 · Capacitor**：把同一个 Web 项目打包成 iOS / Android App，不重写 UI

## 复用关系

- 界面：复用 `apps/web` 的组件
- 逻辑：复用 `@vonsue/shared` 的类型、Provider 抽象、会话模型
- 原生能力（相机、语音、文件系统）在第 7 期按需接入

课程进度见根目录 `docs/课程大纲.md`。
