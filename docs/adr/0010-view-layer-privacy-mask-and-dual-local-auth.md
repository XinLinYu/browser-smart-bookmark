---
status: accepted
---

# 隐私伪装采用视图层映射与「本地主密码 + 可选 WebAuthn」双轨本地鉴权

`PrivacyMask` 仅在扩展视图层生效，以 `CanonicalUrl` 为键在扩展本地存储维护随机字母图标、色块与自定义别名，绝不改写浏览器原生书签的 `title` 与 `url`，且隐私密码哈希与伪装配置严格本地隔离、不随 `BYOS` 明文导出。身份验证以本地 PBKDF2 加盐哈希主密码为跨浏览器基线，同时支持可选绑定 WebAuthn 平台认证器（Windows Hello PIN / 生物识别、macOS Touch ID）；鉴于普通网页内容脚本无法直接以扩展源调用平台认证器，在 `TopBar` 内使用系统 PIN 时通过轻量扩展验证弹窗完成验证。验密粒度支持用户配置（默认每次解除伪装单独验密，可选开启短时宽限期）。

## Considered Options

- **同步调用 `bookmarks.update()` 改写原生书签标题**：可连带隐藏 Chrome/Edge 原生书签管理器中的标题，但扩展无法替换浏览器原生 Favicon 缓存，且原生云同步会把伪装名称传播到未安装扩展的设备，卸载或清库存在丢失原标题风险。
- **仅使用 Windows Hello / WebAuthn 作为唯一鉴权方式**：在普通网页的 `TopBar` 内容脚本、非 HTTPS 页面、未配置 PIN 的主机或部分 Firefox 环境中不可用，会导致隐私保护能力碎片化或无法解锁。

## Consequences

- 严格守住 ADR-0001 原生书签无损与同步零冲突底线，同时按 `CanonicalUrl` 绑定使重复副本与 `TrashSnapshot` 撤回恢复自动继承伪装，避免意外泄露。
- 扩展全链路需统一遵循遮蔽边界：`Workbench` 卡片隐藏真实 URL 行、`TopBar`/`FolderPanel` 不在 Tooltip 暴露真实信息、搜索与 `Omnibox` 仅按伪装别名匹配、`AI 整理` 与 `LinkHealth` 默认跳过并隐藏伪装书签、伪装态隐藏复制链接；点击伪装书签仍可直接打开，修改伪装别名免密，恢复正常或编辑真实 URL 前必须验密。
- 首次启用或未绑定系统 PIN 且忘记主密码时，在 `Workbench` 设置页提供受控兜底重置（通过系统 PIN 重设，或二次确认重置密码并解除全部隐私伪装），避免纯离线架构下的永久锁死。
