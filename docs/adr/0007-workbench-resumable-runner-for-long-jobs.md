---
status: accepted
---

# 在 Workbench 顶层外壳运行范围绑定的可断点续传任务编排器

死链巡检与 `BYOK` 大模型任务（语义去重、相似网站推荐）均由 `Workbench` 顶层外壳托管的统一任务编排器驱动执行，在工作台内部切换模块时绝不卸载中断，并每批立即将绑定分析范围与冻结批次切片的 `JobCheckpoint` 落盘 IndexedDB，支持 `AbortController` 随时停止及关闭标签页后无损续跑，而不在 MV3 Background Service Worker 中常驻长循环。

## Considered Options

- **将死链巡检与 AI 分批队列完全放在 Background Service Worker 中运行**：即便用户关闭 `Workbench` 仍可尝试在后台继续，但 MV3 Service Worker 在空闲或长耗时场景存在被浏览器回收中断的风险，状态恢复与进度观测复杂度高。
- **将任务状态和执行循环留在各个视图组件内部**：实现简单，但在 `Workbench` 切换左侧功能模块时会触发组件卸载，导致前端运行态丢失、旧异步循环滞留并发覆写断点，产生进度中断与计数错位。

## Consequences

- `Workbench` 同属扩展特权源，可无 CORS 限制发起连通性探测与 `BYOK` 流式请求，且不受 Service Worker 30 秒休眠回收影响。
- 用户在工作台内自由切换任意功能模块均不会中断运行中的长任务，导航栏可实时反映活跃任务状态；单类任务强制单活并冻结批次切片，彻底避免并发覆写与恢复时分母跳变。
- 用户需在执行期间保持 `Workbench` 标签页打开；若中途关闭标签页，下次重开可自动还原断点所属范围并无损续跑。
