---
status: accepted
---

# 使用原生 CSS 贝塞尔曲线与轻量 React `<Presence>` 原语构建全站动效

全应用（`Workbench`、`Popup`、`TopBar` 与 `Onboarding`）的所有入场、退场与微交互动效均基于共享 CSS 贝塞尔曲线变量、CSS Grid 平滑高度收拢与极简 React `<Presence>` 卸载延迟原语实现，而不引入 `motion`（Framer Motion）等第三方动画运行时。

## Considered Options

- **在 `Workbench` 与 `Popup` 引入 `motion`（Framer Motion）提供弹簧物理与 FLIP 自动重排，`TopBar` 保持原生 CSS**：声明式动画与自动布局重排体验优秀，但会增加约 35–40KB gzipped 运行时体积，且导致内容脚本与扩展页面形成两套动效语言与维护边界。
- **仅用 CSS 入场动画而不处理元素退场**：无需挂载/卸载协调逻辑，但弹窗关闭、列表删除、浮层收起与标签切换会瞬间消失，交互反馈割裂。

## Consequences

- 扩展内容脚本（注入全部普通网页的 `TopBar`）与扩展页面共用同一套贝塞尔曲线与动画语义，零第三方动效依赖，包体轻量且启动无开销。
- 所有浮层、横幅、卡片、列表项与折叠区均拥有完整的入场与退场动效（含淡出缩放与 Grid 高度平滑收拢），同时大列表交错入场封顶前 12 项以保障 60fps，并统一遵循 `prefers-reduced-motion`。
- 复杂的多维跨容器共享元素重排（Layout FLIP）不在当前原语覆盖范围内，若未来确有强物理拖拽重排诉求需单独评估。
