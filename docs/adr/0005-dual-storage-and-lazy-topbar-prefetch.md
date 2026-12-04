---
status: accepted
---

# 双层存储分层与 TopBar 极轻首载及首屏按需预取

扩展采用 `browser.storage.local` 与扩展源 IndexedDB（Dexie）双层存储：轻量且需跨上下文实时响应的配置（外观排序偏好、`SiteBlocklist`、实例 `clientId` 及独立分区的 `BYOK` 凭据）存入 `storage.local`；大体积或需索引查询的数据（`UrlStats`、`LinkHealth` 缓存、`TrashSnapshot`、AI 任务断点与未来 v1.1 同步基线快照）存入 IndexedDB。注册到普通网页的 `TopBar` 首载脚本仅包含纯 TypeScript 热区监听与消息桥接，剥离 React UI 与拼音字典；仅在首次触发呼出时由 Background 通过 `browser.scripting.executeScript` 按需注入独立 UI 脚本，搜索交由 ESM 模块化的 Background 懒加载拼音库执行。鼠标进入顶边约 50ms 发起的预取仅读取贴顶栏首屏直接展示项、非空根槽位摘要与首屏缓存图标，子目录内容与搜索结果按交互按需拉取，后台绝不向未展开的普通标签页广播书签树。

## Considered Options

- **将 React UI 与拼音库打入首载内容脚本，悬停时预取整棵书签树与全量统计**：实现直接，但导致每个普通网页即使从未呼出贴顶栏也要加载约 600 kB 脚本，且短暂划过顶边即序列化数百 KB 全库数据。
- **通过 `web_accessible_resources` 与动态 `import()` 按需加载 UI 模块**：可省去 `scripting` 权限声明，但需将扩展 JS 资源暴露给宿主页可探测，且在 Firefox MV3 经典内容脚本中动态 ESM 导入兼容性弱于 `browser.scripting.executeScript`。
- **全量数据放 IndexedDB 并向所有打开标签页推送更新**：`TopBar` 运行在宿主页源下无法直读扩展源 IndexedDB，若由后台主动广播至几十个打开的标签页，会显著放大多标签内存占用。

## Consequences

- 普通网页未呼出贴顶栏时仅加载极轻热区监听脚本，且首次悬停预取体积固定与首屏条目数成正比，不再随深层书签库规模膨胀。
- 需在 Manifest 中声明 `scripting` 权限（与既有 `http://*/*`、`https://*/*` 主机权限组合无新增安装告警），且所有 `TopBar` 首屏、子目录与搜索读写统一经由 Background RPC 桥接，数据边界清晰集中。
