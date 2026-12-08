# Browser Smart Bookmark 三平台商店上架与自动发布实战手册

本手册面向 **Chrome Web Store**、**Microsoft Edge Add-ons** 与 **Firefox Add-ons (AMO)**，覆盖从零注册账号、首次手动提审（含可直接复制的权限审核话术与双语表单文案）到启用 GitHub Actions 全自动发版的完整流程。

> **核心原则**：三个商店的**首次建单与首次提交审核**都必须先在各自网页后台手动完成（以获取商店分配的正式扩展 ID）；过审后填入 GitHub Repository Secrets，之后推送 `v*` Tag 即可自动发版。未配置 Secrets 的商店会在 CI 中自动跳过，支持分批上线。

---

## 一、上线前 2 分钟准备：启用 GitHub Pages 隐私政策页

三家商店均要求提供一个**公开、免登录、独立干净**的隐私政策网址（Chrome 商店对直接填写 GitHub `blob/.../PRIVACY.md` 代码页较容易打回，推荐使用已准备好的独立页面 `docs/privacy.html`）。

1. 将当前改动推送到 GitHub `main` 分支。
2. 打开仓库 **Settings → Pages**：
   - **Source**：选择 `Deploy from a branch`
   - **Branch**：选择 `main`，文件夹选择 `/docs`，点击 **Save**
3. 等待约 1 分钟，在浏览器无痕窗口验证以下地址可直接打开：
   - **英文默认页（推荐填给三家商店）**：`https://xinlinyu.github.io/browser-smart-bookmark/privacy.html`
   - **简体中文视图**：`https://xinlinyu.github.io/browser-smart-bookmark/privacy.html?lang=zh-CN`

---

## 二、待上传文件与视觉素材清单

执行 `npm run zip` 和 `npm run zip:firefox` 后，本地已生成可直接上传的 `1.1.3` 成品包与全套合规格视觉素材：

| 用途 | 文件路径 | 规格说明 |
| :--- | :--- | :--- |
| **Chrome & Edge 安装包** | `.output/browser-smart-bookmark-1.1.3-chrome.zip` | Chromium MV3（Chrome 与 Edge 共用） |
| **Firefox 安装包** | `.output/browser-smart-bookmark-1.1.3-firefox.zip` | Firefox MV3（永久 ID：`browser-smart-bookmark@xinlinyu.github.io`） |
| **Firefox 审核源码包** | `.output/browser-smart-bookmark-1.1.3-sources.zip` | 已自动排除 `docs/` 与 `scripts/`，体积精简 |
| **Chrome / Firefox 图标** | `public/icon/128.png` | `128x128` PNG |
| **Edge 商店 Logo（必填）** | `docs/store-assets/edge-logo-300x300.png` | `300x300` PNG（高清矢量重绘） |
| **小宣传磁贴（Chrome / Edge）** | `docs/store-assets/promo-small-440x280-en.png`<br />`docs/store-assets/promo-small-440x280-zh-CN.png` | `440x280` 24-bit 无透明通道 PNG |
| **英文商店截图（5 张）** | `docs/store-assets/en/01..05-*.png` | `1280x800` 24-bit 无透明通道 PNG |
| **中文商店截图（5 张）** | `docs/store-assets/zh-CN/01..05-*.png` | `1280x800` 24-bit 无透明通道 PNG |

> 如后续更新了 `docs/images/` 截图，运行 `node scripts/generate-store-assets.mjs` 即可一键重新生成全部 13 张合规商店图。

---

## 三、开发者账号注册与避坑清单

建议优先开通**完全免费**的 Edge 与 Firefox 立即启动首次提审，Chrome 同步完成注册。

### 1. Firefox Add-ons (AMO) —— 免费、最快跑通
- 入口：https://addons.mozilla.org/developers/
- 步骤：使用 Mozilla 账号登录 → 开启二步验证（2FA）→ 同意开发者分发协议即可提交。
- 注意：本项目已在 `wxt.config.ts` 固定 `gecko.id` 为 `browser-smart-bookmark@xinlinyu.github.io`，**首次上传后将永久绑定此插件且不可再改**。

### 2. Microsoft Edge Add-ons —— 免费
- 入口：https://partner.microsoft.com/dashboard/microsoftedge/overview
- 步骤：使用个人微软账号注册 **Individual（个人）** 开发者，免注册费；注册时需填写验证邮箱（建议与 GitHub 支持渠道一致或使用独立项目邮箱）。
- 避坑：个别新账号可能触发微软身份核验（通常 1–3 个工作日通过）；审核期间可先准备好表单素材。

### 3. Chrome Web Store —— 一次性 \$5 美元
- 入口：https://chrome.google.com/webstore/devconsole
- 步骤：使用 Google 账号登录（需已开启二步验证）→ 支付一次性 **\$5 美元** 注册费（支持 Visa / Mastercard 国际双币卡）。
- **两个必看避坑点**：
  1. **EU DSA 身份声明**：开源免费个人扩展请务必选择 **Non-trader（非商业主体）**！如果误选 Trader，欧盟合规要求会强制公开你的真实家庭住址与电话号码。
  2. **公开联系邮箱（Contact Email）**：Chrome 商店会在插件详情页对外公开展示开发者邮箱；建议在 **Account** 页面单独创建一个项目别名邮箱（例如 Gmail `+bsb` 别名或专门的开源邮箱）并完成验证，避免个人日常邮箱收到垃圾邮件。

---

## 四、中英文商店表单文案（直接复制粘贴）

### 基础元数据

| 字段 | 填报值 |
| :--- | :--- |
| **名称（中英文统一）** | `Browser Smart Bookmark` |
| **分类（Category）** | `Productivity` / `效率工具`（Firefox 可加选 `Bookmarks`） |
| **主页（Homepage URL）** | `https://github.com/XinLinYu/browser-smart-bookmark` |
| **支持网址（Support URL）** | `https://github.com/XinLinYu/browser-smart-bookmark/issues` |
| **隐私政策（Privacy Policy URL）** | `https://xinlinyu.github.io/browser-smart-bookmark/privacy.html` |
| **定价 / 可见性** | Free（免费） / Public（公开发布） |

### 英文版详情（Default: `en`）

**Summary / Short Description（121 chars，三家通用）：**
```text
Local-first multi-column TopBar bookmark enhancer with visit stats, BYOK AI curation, and cross-browser transfer.
```

**Detailed Description（EN）：**
```text
Browser Smart Bookmark is a quiet, local-first bookmark bar enhancer for desktop Chrome, Microsoft Edge, and Firefox. It stays invisible while you read and slides down the instant your cursor reaches the top edge of any webpage.

KEY FEATURES

• Auto-Hide Multi-Column TopBar
Keep full screen height for webpages. Hover the top edge (with velocity filtering and automatic fullscreen-video silence) to reveal your native bookmarks in multi-column panels—no endless narrow scrolling.

• Dynamic Visit Sorting Without Breaking Sync
View bookmarks sorted by Recency, Most Visited, Date Added, or Native Order. Dynamic sorting is view-only and never mutates your browser's underlying bookmark tree or cross-device sync order.

• Full Drag-and-Drop & Cascading Subfolders
Click nested folders to expand cascading subpanels side-by-side. Reorder bookmarks/folders directly in the TopBar or Workbench, drop into folders, or drop two bookmarks together to create a new folder automatically.

• Instant Multi-Column Search & Omnibox Shortcut
Filter by title, URL, folder path, or Chinese pinyin in milliseconds. On restricted pages (such as New Tab or browser settings), press Alt+B to open the full-page Workbench or type "bm " in the address bar.

• Never Overrides Your New Tab
Coexists peacefully with your default homepage or any New Tab extension.

• Privacy Mask with Local Dual-Track Auth
Disguise sensitive bookmarks with generated letter-tile icons and custom aliases across the TopBar, Workbench, search, omnibox, AI tools, and link checker. Unmasking requires your local PBKDF2 master password or optional Windows Hello / Touch ID.

• Cleanup, Link Health & Cross-Browser Transfer
Run instant offline exact deduplication, check dead links and redirects, export/import between Chrome, Edge, and Firefox (JSON/HTML), and roll back any bulk change with automatic local undo snapshots.

• Optional BYOK AI Curation
All core features work 100% offline with no API key. Optionally connect your own LLM API or local Ollama instance for semantic deduplication and similar-site discovery.

PRIVACY & OPEN SOURCE
100% local-first, zero developer servers, zero analytics, zero ads, MIT open-source.
Source code: https://github.com/XinLinYu/browser-smart-bookmark
```

### 简体中文版详情（`zh-CN` / `zh_CN`）

**简短摘要（45 字）：**
```text
本地优先的桌面贴顶多列书签增强扩展，支持访问统计、BYOK 智能整理与跨浏览器迁移。
```

**详细描述（简体中文）：**
```text
Browser Smart Bookmark 是一款安静、顺手的桌面多列贴顶浏览器书签栏增强扩展，支持 Chrome、Microsoft Edge 与 Firefox。平时完全隐身，将鼠标轻移到网页顶边即刻滑出。

核心功能

• 平时隐身、移至顶边即刻展开多列书签栏
把完整屏幕空间留给网页内容；内置速度过滤避免切标签误触，全屏看视频自动静默，也支持针对 Figma、Excalidraw 等自带顶栏的网站一键禁用。悬停文件夹横向多列铺开，告别又窄又长的单列滚动。

• 常用自然上浮，绝不打乱原生同步顺序
支持按「最近访问」「最多访问」「收藏时间」「原生顺序」查看。动态排序仅在视图层生效，绝不改动浏览器底层书签顺序，完全不影响跨设备书签同步。

• 双端自由拖拽整理与级联子面板
点击嵌套子文件夹可在旁并排展开独立子面板，不收起父栏；支持在贴顶栏与全页工作台自由拖拽调序、移入文件夹，将两条书签叠在一起即可自动合并新建文件夹。

• 毫秒级拼音检索与地址栏快搜
支持按标题、网址、文件夹名以及中文全拼/拼音首字母即时检索。在新标签页或浏览器设置页等受限页面，按下 Alt+B 一步打开全页工作台，或直接在地址栏输入 bm 加空格随时搜书签。

• 绝不接管新标签页
与浏览器默认主页或任意新标签页插件和平共存。

• 视图层隐私伪装与本地双轨鉴权
一键将私密书签伪装成随机字母色块与自定义别名，在贴顶栏、工作台、搜索、地址栏、AI 整理与死链巡检全链路遮蔽真实标题与网址，点击照常直达；恢复原状需验证本地 PBKDF2 主密码或可选 Windows Hello PIN / Touch ID。

• 一站整理收藏夹，误删一键撤回
内置免费离线精准去重、死链与重定向巡检、Chrome / Edge / Firefox 无损导入导出，每次批量清理前自动保存本地撤回快照。

• 可选 BYOK 智能整理
全部核心功能无需 API Key 开箱即用；按需填入你自己的大模型接口或连接本地 Ollama，即可使用语义去重与相似网站推荐。

隐私与开源承诺
100% 本地优先、无开发者服务器、免登录、零追踪、零广告，基于 MIT 协议开源。
源码仓库：https://github.com/XinLinYu/browser-smart-bookmark
```

---

## 五、三平台首次手动提审攻略（含权限审核话术）

### 1. Chrome Web Store 首次提交

1. 进入 [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) → **New Item** → 上传 `.output/browser-smart-bookmark-1.1.3-chrome.zip`。
2. **Store listing**：
   - 默认语言 `English`：填入英文摘要、详细描述、分类 `Productivity`，上传 `public/icon/128.png`、`docs/store-assets/en/01..05-*.png`（5 张 `1280x800`）、`docs/store-assets/promo-small-440x280-en.png`。
   - 点击 **Add language → Chinese (Simplified)**：填入中文摘要、详细描述，上传 `docs/store-assets/zh-CN/01..05-*.png` 与 `docs/store-assets/promo-small-440x280-zh-CN.png`。
   - 填写 Official URL（可选）、Homepage URL、Support URL。
3. **Privacy practices（关键审核项，请逐项精确填写）**：
   - **Single purpose description**：
     ```text
     Enhance native browser bookmarks with an auto-hiding multi-column TopBar overlay, visit-based view sorting, local organization workbench, link health checking, and optional user-configured BYOK AI curation.
     ```
   - **Are you using remote code?** → 选择 **No, I am not using Remote code**（所有代码均打包在扩展包内，无任何远程 JS 加载）。
   - **逐条权限 Justification（复制对应英文填入）**：
     - `bookmarks`:
       ```text
       Required to read the user's native browser bookmark tree for the multi-column TopBar, popup, omnibox search, and Workbench, and to create, rename, move, delete, deduplicate, or import bookmarks only when explicitly requested by the user.
       ```
     - `storage`:
       ```text
       Required to persist local-only URL visit counts, UI layout and theme preferences, per-site TopBar disable rules, undo snapshots, dead-link inspection results, Privacy Mask aliases/salted hashes, and optional user-entered BYOK AI settings strictly on the user's device.
       ```
     - `activeTab`:
       ```text
       Required to read the active tab's title, URL, and origin only when the user clicks the extension toolbar icon to bookmark the current page or toggle the TopBar on the current site.
       ```
     - `favicon`:
       ```text
       Required to display website icons for bookmarks using Chrome's built-in local _favicon cache without sending any bookmarked domains to third-party favicon proxy servers.
       ```
     - `scripting`:
       ```text
       Required to lazily inject the Shadow DOM TopBar UI bundle (/topbar-ui.js) into the active webpage only after the user hovers the top edge or triggers the Alt+B shortcut, keeping initial page overhead minimal.
       ```
     - `host_permissions` (`http://*/*`, `https://*/*`):
       ```text
       Required for three core user-facing capabilities: (1) mounting the auto-hiding TopBar bookmark overlay when the user moves the cursor to the top edge of any http/https webpage, (2) running user-initiated dead-link checks against arbitrary bookmarked URLs in the Workbench, and (3) sending user-initiated BYOK AI requests directly to the user's own chosen LLM endpoint or local Ollama server. No webpage content is ever collected or transmitted to the developer.
       ```
   - **Data usage**：
     - **不勾选**任何「我们收集用户数据」选项（扩展无开发者后端，全部数据仅存本地；可选 BYOK 仅由用户主动填入自有 Key 直连自选端点）。
     - 勾选底部的三项合规认证声明（Limited Use 认证）。
   - **Privacy policy URL**：`https://xinlinyu.github.io/browser-smart-bookmark/privacy.html`
4. **Distribution**：Visibility 选 **Public**，Regions 选 **All regions** → 点击 **Submit for review**。
5. 提交后记住 URL 里的 32 位 **Extension ID**（如 `abcdefghijklmnopqrstuvwxyzabcdef`），用于后续 CI 自动发版。

---

### 2. Microsoft Edge Add-ons 首次提交

1. 进入 [Partner Center — Microsoft Edge](https://partner.microsoft.com/dashboard/microsoftedge/overview) → **Create new extension**。
2. **Packages**：直接上传 `.output/browser-smart-bookmark-1.1.3-chrome.zip`（与 Chrome 完全通用）。
3. **Properties**：Category 选 `Productivity`，填写 Privacy policy URL：`https://xinlinyu.github.io/browser-smart-bookmark/privacy.html` 与 Website URL。
4. **Store listings**：
   - 添加 `English (United States)` 与 `Chinese (Simplified)` 两种语言；
   - 上传 `docs/store-assets/edge-logo-300x300.png`（必填 `300x300` Logo）、对应语言的 5 张 `1280x800` 截图与 `440x280` 小宣传磁贴。
5. **Availability**：勾选 **Public**，Market 选全部市场。
6. **Notes for certification（直接复制填入）**：
   ```text
   No account or login is required.
   How to test:
   1. Open any standard http/https webpage (e.g. https://example.com) and move the mouse cursor to the very top edge of the viewport to reveal the multi-column TopBar bookmark overlay, or press Alt+B.
   2. Click the toolbar icon to bookmark the current page, toggle per-site disable, or adjust TopBar sensitivity and trigger zone.
   3. Press Alt+B on a new tab (or click the Workbench icon) to open the full-page Workbench for multi-column browsing, offline exact deduplication, dead-link checking, and JSON/HTML export/import.
   4. BYOK AI features are strictly optional; all core features operate 100% locally with zero developer servers.
   ```
7. 提交后记录该扩展的 **Product ID**（UUID 格式），用于后续 CI 自动发版。

---

### 3. Firefox Add-ons (AMO) 首次提交

1. 进入 [AMO Developer Hub](https://addons.mozilla.org/developers/addon/submit/distribution) → 选择 **On this site**（公开发布 Listed）。
2. **Upload Version**：上传 `.output/browser-smart-bookmark-1.1.3-firefox.zip`。
3. 兼容性勾选：仅保留 **Firefox**（桌面端），**取消勾选** Firefox for Android。
4. **Source Code Submission**：当页面询问 *"Do You Need to Submit Source Code?"* 时，选择 **Yes**，并上传 `.output/browser-smart-bookmark-1.1.3-sources.zip`（因为项目使用 TypeScript + Vite/WXT 打包压缩，AMO 强制要求提供源码）。
5. **Notes to Reviewer（直接复制填入）**：
   ```text
   Build Environment: Node.js 22 LTS + npm (Linux / macOS / Windows).

   Steps to reproduce the submitted build from the sources archive:
   1. Extract the sources ZIP.
   2. Run: npm ci
   3. Run: npm run build:firefox
   4. Compare `.output/firefox-mv3/` with the submitted extension ZIP.

   Notes on permissions & data_collection_permissions:
   - 100% local-first: zero developer servers, zero analytics, zero telemetry.
   - Host permissions (`http://*/*`, `https://*/*`) are requested interactively by the user (`browser.permissions.request`) in the Welcome page, Popup, or Workbench. They are used for: (1) mounting the TopBar bookmark overlay on webpages, (2) user-initiated dead-link checks, (3) direct `/favicon.ico` fetches from bookmarked origins (no third-party favicon proxy), and (4) optional user-initiated BYOK AI requests sent directly to the user's own configured LLM endpoint or local Ollama instance.
   ```
6. **License**：选择 **MIT License**。
7. **Describe Your Add-on**：
   - 默认语言 `English (US)`：填入英文 Summary、Description、Category（`Bookmarks` / `Productivity`）、Homepage、Support Site、Privacy Policy 链接并粘贴 `PRIVACY.md` 英文正文，上传 `docs/store-assets/en/01..05-*.png`。
   - 切换添加语言 `Chinese (Simplified)`：填入中文 Summary 与 Description，上传 `docs/store-assets/zh-CN/01..05-*.png`。
8. 点击提交审核。

---

## 六、配置 GitHub Actions 全自动发版（支持分批启用）

仓库已内置 [.github/workflows/release.yml](../.github/workflows/release.yml) 与 Firefox 审核元数据 [amo-metadata.json](store/amo-metadata.json)。

### 1. GitHub Repository Secrets 配置总表

在 GitHub 仓库进入 **Settings → Secrets and variables → Actions → New repository secret**，按需添加已过审商店的凭证（**未配置的商店会自动跳过，不会导致流水线报错**）：

| 商店 | Secret 名称 | 获取位置与说明 |
| :--- | :--- | :--- |
| **Chrome (API v2)** | `CHROME_PUBLISHER_ID` | Chrome Web Store 开发者后台 **Account** 页面顶部的 Publisher ID |
| **Chrome (API v2)** | `CHROME_EXTENSION_ID` | 首次上传后分配的 32 位扩展 ID |
| **Chrome (API v2)** | `CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL` | Google Cloud Service Account JSON 中的 `client_email` |
| **Chrome (API v2)** | `CHROME_SERVICE_ACCOUNT_PRIVATE_KEY` | Google Cloud Service Account JSON 中的 `private_key`（直接复制完整 PEM 或 JSON 原值均可，流水线会自动处理 `\n`） |
| **Edge (API v1.1)** | `EDGE_PRODUCT_ID` | Edge Partner Center 扩展详情页的 Product ID |
| **Edge (API v1.1)** | `EDGE_CLIENT_ID` | Edge Partner Center → **Publish API** → Enable API 后生成的 Client ID |
| **Edge (API v1.1)** | `EDGE_API_KEY` | 同上 **Publish API** 页面生成的 API Key（有效期到期前需轮换） |
| **Firefox (AMO v5)** | `FIREFOX_JWT_ISSUER` | https://addons.mozilla.org/developers/addon/api/key/ 页面生成的 JWT issuer |
| **Firefox (AMO v5)** | `FIREFOX_JWT_SECRET` | 同上页面生成的 JWT secret（`FIREFOX_EXTENSION_ID` 已固定写入流水线，无需重复配置） |

#### Chrome Web Store API v2 服务账号配置速查（v1.1 已停用）
1. 打开 [Google Cloud Console](https://console.cloud.google.com/) 新建或选定一个项目 → 在 **APIs & Services → Library** 中启用 **Chrome Web Store API**。
2. 进入 **IAM & Admin → Service Accounts** → 创建一个服务账号（如 `cws-publisher`）→ 进入该账号 **Keys → Add Key → Create new key → JSON** 并下载密钥文件。
3. 打开 [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) → **Account** → 找到 **API access / Service accounts** 区域，把 JSON 里的 `client_email` 添加为授权发布者。
4. 将 `client_email`、`private_key`、`Publisher ID`、`Extension ID` 写入上方 4 个 GitHub Secrets。

### 2. 上线后先做一次零风险鉴权演练（Dry Run）

配置好任意一家商店的 Secrets 后：
1. 打开 GitHub 仓库 **Actions → Release & Publish Stores → Run workflow**。
2. 勾选 `dry_run = true`（仅验证各商店 API 认证，**不上传也不提审**），`target` 选 `all` 或单个商店，点击运行。
3. 在运行摘要里确认对应商店显示 `Dry-run passed`，未配置商店显示 `Skipped (secrets not configured)`。

### 3. 日常发版标准流程

后续每次发布新版本（例如 `1.1.4`）：
1. 修改 `package.json`（与 `package-lock.json`）中的 `version` 为 `1.1.4` 并提交到 `main`。
2. 推送对应 Tag：
   ```bash
   git tag v1.1.4
   git push origin main --tags
   ```
3. GitHub Actions 将自动完成：
   - 校验 Tag 与 `package.json` 版本一致 + `npm run typecheck`
   - 打包 Chrome/Edge 与 Firefox 安装包及精简源码包
   - 自动创建 GitHub Release 并挂载全部 3 个 ZIP
   - 向已配置 Secrets 的商店上传并提交审核（Firefox 自动附带 `-sources.zip` 与 `docs/store/amo-metadata.json`）

如需先上传草稿不自动提审，可直接在 GitHub Actions 手动运行 `Run workflow` 并勾选 `skip_submit_review = true`。

---

## 七、常见审核退回点与应对速查

| 商店 | 常见退回原因 | 本项目已采取的预防与应对 |
| :--- | :--- | :--- |
| **Chrome** | `host_permissions` 过宽或未解释用途 | 上文已提供逐条精准 Justification，且明确说明零网页采集、零远程代码 |
| **Chrome** | 隐私政策链接指向 GitHub `blob` 页面或无法访问 | 使用独立静态页 `docs/privacy.html` 托管在 GitHub Pages，无登录墙、无外链依赖 |
| **Chrome** | 截图含 Alpha 透明通道或分辨率不等于 `1280x800` | `scripts/generate-store-assets.mjs` 强制剥离 Alpha，输出严格 `1280x800` 24-bit RGB PNG |
| **Edge** | 缺少 `300x300` Logo 或测试说明不明确 | 已生成 `docs/store-assets/edge-logo-300x300.png` 并提供分步 Certification Notes |
| **Firefox** | 构建产物无法与源码包复现，或未附带源码 | `wxt.config.ts` 自动排除非构建资源，CI 与手册均明确固定 Node 22 + `npm ci` + `npm run build:firefox` |
| **Firefox** | 审核员询问 BYOK 外发与 `data_collection_permissions` | 若 AMO 人工审核认为用户自配 BYOK 仍需在 manifest 标注可选数据类别，可按审核员邮件指出的具体 enum 补充 `optional` 项后重提即可 |
