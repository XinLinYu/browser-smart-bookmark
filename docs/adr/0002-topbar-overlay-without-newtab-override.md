---
status: accepted
---

# 采用惰性 Shadow DOM 贴顶书签栏且不接管新标签页

由于桌面浏览器沙箱禁止扩展改造原生书签栏下拉菜单，同时 `chrome_url_overrides.newtab` 与第三方新标签页插件全局互斥且无法按需开关，我们决定以普通网页的惰性挂载 Shadow DOM「贴顶书签栏 (`TopBar`)」作为默认日常入口，并在 `manifest.json` 中明确不接管 `newtab`。在原生新标签页、第三方新标签页及 `chrome://` 等脚本禁区，通过全局快捷键（切换至 `Workbench`）、`Popup` 入口与 `Omnibox` 关键词快搜兜底。

## Considered Options

- **静态接管新标签页 (`chrome_url_overrides.newtab`)**：可覆盖每次 `Ctrl+T`，但会直接顶掉用户已装的第三方新标签页扩展且无法在扩展内关闭。
- **仅靠工具栏 Popup 弹窗**：免去全站注入权限，但打开任意非当前文件夹书签需要「点图标 → 找文件夹 → 点链接」，操作动线比贴顶悬停多一步。

## Consequences

- 普通网页保持「贴顶悬停 → 划过文件夹 → 单击打开」的一步极短动线，且与第三方新标签页插件完全和平共存。
- 需要申请网页主机权限以注入贴顶热区与样式隔离的 Shadow DOM，并需处理网页全屏自动静默、站点屏蔽名单以及 Firefox MV3 可选主机权限引导。
