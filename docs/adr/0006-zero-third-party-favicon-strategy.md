---
status: accepted
---

# 零第三方请求的跨浏览器 Favicon 获取策略

Chrome 与 Edge 使用原生本地 `_favicon/` API（经 `web_accessible_resources` 供 `TopBar` Shadow DOM 直接渲染）；由于 Firefox 不支持 `_favicon/`，扩展绝不降级调用 Google S2 等第三方公共图标服务，而是仅在用户访问已收藏站点或通过扩展打开书签时本地提取并缓存网站图标至 IndexedDB，尚未缓存的条目使用确定性域名首字母徽标占位（工作台保留手动按需直连原站刷新图标的选项）。

## Considered Options

- **Firefox 降级使用 Google S2 / DuckDuckGo 公共图标接口**：可立即为所有未访问书签补齐图标，但会将用户全部收藏域名外发至第三方服务器，违背零隐私采集承诺，且在内网或受限网络环境下大量超时裂图。

## Consequences

- 严守 100% 本地优先与零隐私外泄原则，内网与离线场景无裂图阻塞。
- Firefox 新装扩展初期，尚未重新访问过的旧书签会先展示确定性首字母徽标，随日常使用逐步补齐真实站点图标。
