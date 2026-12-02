# 望叙 · 桌面端（预留）

> 这个目录目前是占位。桌面端计划在第 7 期实现。

##  planned stack

- **Tauri** + 现有 Web 界面
- 复用 `apps/web` 的 UI 组件与 `@vonsue/shared` 的全部逻辑
- 不重写界面，只加一层原生壳

## 为什么现在不建代码

桌面端和 Web 端共用同一套 React 界面。在第 6 期做 PWA、第 7 期做 Tauri 之前，
提前建目录只会带来空文件和配置负担。到时候这里会放：

```
apps/desktop/
├── src-tauri/     # Rust 侧：窗口、托盘、文件系统权限
└── package.json   # 指向 apps/web 的构建产物
```

课程进度见根目录 `docs/课程大纲.md`。
