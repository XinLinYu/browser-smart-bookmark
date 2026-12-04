---
status: accepted
---

# RootSlot 采用 1:N 原生根节点模型以兼容 Chrome 账号与本地双书签栏

Chrome 官方 Bookmarks API 允许同一 `folderType`（如 `bookmarks-bar`、`other`、`mobile`）同时返回多个顶层原生根节点，并通过 `syncing` 字段区分账号同步书签与本地书签。因此我们将 `RootTreeMap` 建模为每个 `RootSlot` 对应一组原生根节点（`Record<RootSlot, readonly Folder[]>`），而非 1:1 映射：全库检索、贴顶栏展示与导出自动聚合同一槽位下的全部原生根节点，新建与合并导入默认定位至优先写入根（账号根 `syncing: true` 优先，其次本地根），覆盖导入清空槽位内全部原生根并在快照中保留各节点的原生根归属以便无损还原。

## Considered Options

- **同一 `RootSlot` 仅保留首个命中的原生根节点**：代码结构最简单，但 Chrome 同时存在账号与本地书签栏时会直接遗漏整栏书签，导致检索与导出缺失。
- **读取时在内存中强行拼合成单个虚拟根 `Folder`**：可保持 `Folder | null` 旧签名，但丢失真实原生 `id` 与 `syncing` 归属，导致目录树无法区分账号与本地来源、写入与快照还原难以精准定位目标根节点。

## Consequences

- Chrome 双书签栏用户的账号与本地书签均可完整浏览、检索与导出，且单根节点浏览器（Firefox 与普通 Chrome 配置）在界面上保持无额外干扰的原有呈现。
- 涉及根树遍历与目标根解析的模块均通过统一辅助函数处理多根集合，并在 `TrashSnapshot` 中保留 `rootId` / `syncing` 亲和字段。
