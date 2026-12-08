# Privacy Policy — Browser Smart Bookmark

**Last Updated:** December 8, 2026  
**Project Repository:** https://github.com/XinLinYu/browser-smart-bookmark  
**Web Version:** https://xinlinyu.github.io/browser-smart-bookmark/privacy.html

[English](#english) · [简体中文](#简体中文)

---

## English

### 1. Overview & Local-First Commitment

**Browser Smart Bookmark** is an open-source (MIT License), local-first browser extension for desktop Chrome, Microsoft Edge, and Firefox.

- **No developer servers:** We do not operate any cloud backend, analytics server, or telemetry endpoint.
- **No accounts, no tracking, no ads:** We do not collect, store, share, or sell personal information or browsing history.
- **100% local by default:** All core features—including the TopBar bookmark overlay, multi-column folder browsing, visit-frequency sorting, instant pinyin/keyword search, Privacy Mask, local exact deduplication, undo snapshots, and JSON/HTML cross-browser transfer—work entirely inside your local browser.

### 2. Data Accessed and How It Is Used

| Data / Permission | Purpose | Storage / Transmission |
| :--- | :--- | :--- |
| **Native Bookmarks** (`bookmarks`) | Display your existing bookmark hierarchy in the TopBar, popup, omnibox (`bm`), and Workbench; perform create/edit/move/delete/import actions strictly when initiated by you. | Stays in your browser's native bookmark storage. Never sent to the developer. |
| **Local Stats, Settings & Cache** (`storage`, IndexedDB) | Store URL visit counts, last-visited timestamps, TopBar layout/theme preferences, per-site disable rules, undo snapshots, dead-link check results, and local favicon cache (Firefox). | Stored strictly on your local device. Never sent to the developer. |
| **Active Tab Info** (`activeTab`) | Read the active tab's title, URL, and origin when you open the popup or save/toggle the current site. | Used transiently in local extension memory only. |
| **Webpage Overlay & Direct Network Requests** (`scripting`, `host_permissions` for `http://*/*` and `https://*/*`) | Inject the TopBar Shadow DOM overlay into webpages you visit; run user-initiated dead-link checks against bookmarked URLs; fetch `/favicon.ico` directly from bookmarked origins on Firefox (zero third-party favicon proxy); connect to user-configured AI endpoints. | Webpage DOM content is never harvested or transmitted. Network requests go only to origins you explicitly invoke. |
| **Privacy Mask & Local Auth** | Store masked bookmark display aliases, locally salted PBKDF2 master password hashes, and optional device-bound WebAuthn / Windows Hello / Touch ID metadata. | Strictly isolated in local storage; never exported to JSON/HTML backups and never included in AI or dead-link requests. |

### 3. Optional User-Initiated External Connections

By default, Browser Smart Bookmark makes **no external API calls**. Network requests to external origins happen only when you explicitly trigger one of the following optional features:

1. **BYOK AI Curation (Semantic Deduplication & Similar-Site Discovery):** Only after you enter your own API endpoint/key (or connect a local Ollama instance) and manually start an AI task does your browser send the titles, URLs, and folder names of **non-masked** bookmarks directly to the AI provider you selected. Your API key is stored locally in browser storage and is excluded from all backup exports. If you use local Ollama, data never leaves your machine.
2. **Dead-Link Health Check:** Only when you manually start a health check in the Workbench does the extension send direct HTTP HEAD/GET requests to **non-masked** bookmark URLs to verify reachability and redirects.
3. **Direct Favicon Fetching (Firefox):** On Chrome and Edge, icons are read from the browser's built-in `_favicon` cache. On Firefox, icons are fetched directly from each bookmarked site's own `/favicon.ico` without calling any third-party favicon proxy service.

### 4. Data Sharing & Store Policy Compliance

- We **do not** sell, rent, or transfer user data to third parties.
- The use of information received from browser APIs adheres to the **Chrome Web Store User Data Policy**, including the **Limited Use** requirements, as well as the Microsoft Edge Add-ons and Mozilla Add-ons (AMO) privacy policies.

### 5. Data Retention & Deletion

Because all extension data lives solely on your device:

- You can clear local statistics, cached icons, AI credentials, or Privacy Mask data at any time in **Workbench → Settings** (or by resetting the extension's storage).
- Uninstalling the extension removes all extension-managed local storage immediately while leaving your browser's native bookmarks intact.

### 6. Contact & Support

If you have any privacy questions, security reports, or feedback, please open an issue on GitHub:  
https://github.com/XinLinYu/browser-smart-bookmark/issues

---

## 简体中文

### 1. 概述与本地优先承诺

**Browser Smart Bookmark** 是一款基于 MIT 协议开源、100% 本地优先的桌面浏览器书签增强扩展（支持 Chrome、Microsoft Edge 与 Firefox）。

- **无开发者服务器**：我们不运营任何云端后端、统计分析服务或遥测接口。
- **免登录、零追踪、零广告**：我们不收集、不存储、不共享、也不出售任何个人身份信息或浏览记录。
- **默认全本地运行**：包括贴顶多列书签栏、访问频率排序、实时拼音与关键词检索、隐私伪装、本地精准去重、撤回快照及 JSON/HTML 跨浏览器导入导出在内的全部核心功能，均完全在你的本地浏览器内运行。

### 2. 访问的数据范围与用途

| 数据 / 权限 | 用途说明 | 存储与传输方式 |
| :--- | :--- | :--- |
| **浏览器原生书签**（`bookmarks`） | 在贴顶栏、弹窗、地址栏（`bm`）和工作台展示你的原生书签目录；仅在你主动操作时执行新增、编辑、拖拽移动、删除或导入导出。 | 直接读写浏览器原生书签，绝不发送给开发者。 |
| **本地统计、偏好与缓存**（`storage`、IndexedDB） | 本地保存书签访问次数、最近访问时间、贴顶栏布局与主题偏好、单站禁用列表、误删撤回快照、死链检测结果与本地图标缓存（Firefox）。 | 严格保存在本机浏览器存储中，绝不发送给开发者。 |
| **当前标签页信息**（`activeTab`） | 仅在你点击工具栏图标或触发收藏/单站禁用时读取当前网页的标题、网址与域名。 | 仅在扩展本地内存临时使用。 |
| **网页贴顶浮层与直连请求**（`scripting`、`http://*/*` 与 `https://*/*` 主机权限） | 在访问的普通网页按需挂载 Shadow DOM 贴顶书签栏；响应你的手动指令执行死链巡检、在 Firefox 直接向书签源站拉取 `/favicon.ico`（零第三方图标代理）以及直连你自配的 AI 接口。 | 不采集或上传任何网页正文内容；外发请求仅指向你主动触发的目标。 |
| **隐私伪装与本地双轨鉴权** | 本地保存隐私书签的伪装别名、PBKDF2 加盐主密码哈希以及可选的本机 WebAuthn / Windows Hello / Touch ID 凭证元数据。 | 严格本地隔离，绝不写入 JSON/HTML 导出文件，也绝不参与 AI 整理或死链巡检。 |

### 3. 可选的、由用户主动触发的外部连接

默认情况下，本扩展**不会发起任何外部接口请求**。仅当你主动触发以下可选功能时，浏览器才会直接向对应目标发起请求：

1. **BYOK AI 智能整理（语义去重与相似网站推荐）**：仅当你自行填写模型 API 接口与 Key（或连接本地 Ollama）并手动点击开始任务后，浏览器才会将**未标记隐私**书签的标题、网址和文件夹名直连发往你所选的模型服务商。你的 API Key 仅存本机且绝不随备份导出；若使用本地 Ollama，则全程完全离线。
2. **死链巡检**：仅当你在工作台手动点击开始检测时，扩展才会向**未标记隐私**书签的原始网址发起直接 HTTP HEAD/GET 请求以检查连通性与重定向。
3. **站点图标获取（Firefox）**：Chrome 与 Edge 直接读取浏览器内置 `_favicon` 缓存；Firefox 直接请求书签目标站点自身的 `/favicon.ico`，不经过任何第三方图标代理服务器。

### 4. 数据共享与商店政策合规

- 我们**不会**向任何第三方出售、出租或转让用户数据。
- 本扩展对浏览器 API 数据的使用严格遵守 **Chrome Web Store 用户数据政策**（含 **Limited Use 限制使用要求**），以及 Microsoft Edge Add-ons 与 Mozilla Add-ons (AMO) 的隐私规范。

### 5. 数据保留与删除

由于全部扩展数据仅保存在你的本机设备：

- 你可随时在 **工作台 → 设置** 中清除本地统计、缓存、AI 密钥或重置隐私伪装配置。
- 卸载本扩展将立即清除所有扩展本地存储数据，同时完整保留你的浏览器原生书签不受影响。

### 6. 联系与支持

如对隐私政策有疑问、安全反馈或功能建议，欢迎在 GitHub Issues 联系我们：  
https://github.com/XinLinYu/browser-smart-bookmark/issues
