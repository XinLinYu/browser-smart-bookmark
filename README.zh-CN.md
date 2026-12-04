<div align="center">

<img src="public/icon/128.png" alt="Browser Smart Bookmark" width="80" height="80" />

# Browser Smart Bookmark

[English](README.md) &nbsp;·&nbsp; **简体中文**

**一款安静、顺手的多列贴顶浏览器书签栏——平时隐身，指尖移到网页顶边即刻滑出。**<br />
直接读取浏览器原生书签，不接管新标签页、数据全部存在本地，内置常用上浮、AI 去重与相似网站推荐、死链巡检和 Chrome / Edge / Firefox 跨浏览器迁移。

<p>
  <a href="https://github.com/XinLinYu/browser-smart-bookmark/releases/latest">
    <img src="https://img.shields.io/github/v/release/XinLinYu/browser-smart-bookmark?style=flat-square&color=c26a0a&label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC" alt="最新版本" />
  </a>
  <img src="https://img.shields.io/badge/%E6%94%AF%E6%8C%81%E6%B5%8F%E8%A7%88%E5%99%A8-Chrome%20%C2%B7%20Edge%20%C2%B7%20Firefox-1f2937?style=flat-square" alt="Chrome, Edge, Firefox" />
  <img src="https://img.shields.io/badge/%E7%95%8C%E9%9D%A2%E8%AF%AD%E8%A8%80-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%C2%B7%20English-0f766e?style=flat-square" alt="简体中文与英文" />
  <img src="https://img.shields.io/badge/%E9%9A%90%E7%A7%81%E6%9E%B6%E6%9E%84-100%25%20%E6%9C%AC%E5%9C%B0%E4%BC%98%E5%85%88-15803d?style=flat-square" alt="100% 本地优先" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/%E5%BC%80%E6%BA%90%E5%8D%8F%E8%AE%AE-MIT-4f46e5?style=flat-square" alt="MIT 开源协议" />
  </a>
  <a href="https://github.com/XinLinYu/browser-smart-bookmark/stargazers">
    <img src="https://img.shields.io/github/stars/XinLinYu/browser-smart-bookmark?style=flat-square&color=d97706&label=Stars" alt="GitHub Stars" />
  </a>
</p>

<p>
  <a href="#快速安装与上手"><strong>快速安装</strong></a> &nbsp;·&nbsp;
  <a href="#全部真实界面一览">真实界面一览</a> &nbsp;·&nbsp;
  <a href="#快捷键与日常技巧">快捷键与技巧</a> &nbsp;·&nbsp;
  <a href="#隐私与本地优先承诺">隐私承诺</a> &nbsp;·&nbsp;
  <a href="#常见问题">常见问题</a>
</p>

<img src="docs/images/zh-CN/topbar-columns.png" alt="Browser Smart Bookmark 贴顶多列书签栏真实界面" width="960" />

</div>

---

## 为什么做 Browser Smart Bookmark？

浏览网页时，传统书签栏总是让人两难：常驻显示会一直占掉屏幕顶部空间，隐藏起来又经常翻找麻烦；一旦文件夹里存了几十上百个网站，又窄又长的单列下拉菜单只能不停滚轮往下翻。而不少第三方书签插件又会强行接管新标签页，甚至要求先注册云账号才能整理自己的收藏夹。

**Browser Smart Bookmark** 想把书签体验拉回最舒服的状态：

- **平时隐身，要用即来** —— 浏览网页时把空间完整留给内容本身，把鼠标轻轻移到窗口最顶边，书签栏顺滑展开；内置速度过滤避免切标签时误触发，全屏看视频自动静默，也能针对特定网站一键关闭。
- **满屏多列展开，少翻页** —— 悬停文件夹时按视口高度横向多列平铺，几十上百条书签一眼扫完，不再在窄窄的菜单里反复滚动。
- **常用书签自然靠前，不乱原生顺序** —— 文件夹里自动按「最近访问」或「最多访问」让常用网站浮到前面，但绝不改动浏览器原本的书签顺序，多设备自带同步不会冲突打架。
- **绝不抢占你的新标签页** —— 与浏览器默认首页或你喜欢的新标签页插件和平共存；无论身处哪个页面，按 `Alt + B`、地址栏输入 `bm `，或点一下工具栏图标都能随时直达。
- **一站整理收藏夹，误删也能一键撤回** —— 免费离线秒查重复书签，按需接入自己的大模型（或本地 Ollama）做语义去重与相似网站发现，自动巡检死链与重定向网址，并支持 Chrome / Edge / Firefox 无损迁移；每次批量清理前都会自动保存本地撤回快照。

---

## 全部真实界面一览

以下所有截图均来自真实运行中的扩展界面。

### 1. 贴顶书签栏与满屏多列文件夹

在任意普通网页将鼠标轻移到视口最顶边，就能呼出同步浏览器原生收藏夹的贴顶书签栏——包含置顶书签、文件夹、右侧按需折叠的「其他书签」等根入口，以及一键「收藏当前页」和进入全页工作台的快捷按钮。

- **单行横滚 / 多行展开随心切**：书签多时既可以单行顺滑滚轮横向浏览，也能展开成多行一览无余。
- **多种排序不改原生顺序**：支持按「最近访问」「最多访问」「收藏时间」「原生顺序」查看，清晰标注访问次数。
- **轻巧右键菜单**：右键任意书签可直接当前页 / 后台打开、复制链接、就地编辑标题与网址、重置访问次数或安全删除。

<p align="center">
  <img src="docs/images/zh-CN/topbar-columns.png" alt="贴顶书签栏与多列文件夹展开界面" width="920" />
</p>

---

### 2. 深色模式与级联子文件夹面板

界面支持「跟随系统」「浅色」「深色」三种主题，深色模式柔和护眼、与深色网页自然融为一体。

在多列文件夹面板中，**点击**任意嵌套子文件夹会在旁边直接展开独立的级联子面板，不会收起父级列表（靠近屏幕边缘时自动向左翻转展开）；再次点击同一子文件夹即可轻松收起。

<p align="center">
  <img src="docs/images/zh-CN/topbar-dark.png" alt="深色模式贴顶书签栏与级联子面板" width="920" />
</p>

---

### 3. 贴顶即时搜索与拼音检索

左侧搜索区支持在「仅图标」与「常驻输入框」之间自由切换。输入关键词后会即时铺开多列搜索结果，清晰展示所属文件夹路径和访问次数——同时支持标题、网址、文件夹名，以及**中文全拼与拼音首字母**（例如输入 `kaifa` 即可快速找到「开发与文档」相关书签）。

在新标签页或浏览器设置页等受限页面中，也可以直接在浏览器地址栏输入 `bm` 加空格实时搜书签，或随时按 `Alt + B` 一步打开全页工作台。

<p align="center">
  <img src="docs/images/zh-CN/topbar-search.png" alt="贴顶书签栏实时拼音搜索结果界面" width="920" />
</p>

---

### 4. 工具栏弹窗 —— 随手调手感与单站控制

点击浏览器右上角的扩展图标，不用离开当前网页就能完成所有高频设置：

- **当前页快捷操作**：一键「收藏当前页」，或在自带顶部菜单栏的网页工具（如 Figma、Excalidraw、Miro）上「当前站点禁用贴顶栏」。
- **样式与排序即时切换**：自由切换搜索框形态、单行横滚 / 多行展开、文件夹排序方式与顶边触发灵敏度（快速 / 标准 / 稳重）。
- **呼出热区实时可视化调节**：拖动顶边高度（`2–32 px`）和水平宽度（`20–100%`）滑块时，当前网页顶边会实时亮起热区范围预览，轻松调出最趁手的手感。
- **主题与语言**：随时切换浅色 / 深色主题以及简体中文 / English 界面。

<p align="center">
  <img src="docs/images/zh-CN/popup.png" alt="工具栏弹窗快捷设置界面" width="340" />
</p>

---

### 5. 全页工作台 —— 多列书签浏览

在新标签页或受限页按下 `Alt + B`，或点击贴顶栏 / 弹窗中的工作台入口，即可打开宽敞的**全页工作台**。

**多列书签**视图左侧呈现完整目录树（如果浏览器同时存在「账号」与「本地」书签栏也会清晰区分），顶部支持即时拼音检索与四种排序切换，右侧以大视野多列卡片铺开书签，方便日常集中整理、编辑与删除（删除后立即弹出撤回提示条）。

<p align="center">
  <img src="docs/images/zh-CN/workbench-library.png" alt="全页工作台多列书签浏览界面" width="920" />
</p>

---

### 6. 全页工作台 —— AI 整理（本地去重、语义去重与相似网站推荐）

针对日积月累越来越乱的收藏夹，AI 整理页面提供了三个由浅入深的实用工具：

- **本地精准去重（完全免费、离线秒查）**：自动剥离链接末尾的追踪参数（如 `?utm_source=...`、`?ref=...`），瞬间找出散落在不同文件夹里的重复书签。选好要保留的那一条即可一键合并清理，并自动把访问次数合并过去，全程不消耗任何 AI 额度。
- **AI 语义去重（按需接入）**：接入自己的大模型后，能识别网址不同但指向同一工具、镜像站或高度重复的文档；书签很多时自动分批推进并支持断点续跑，实时展示模型思考与进度，全部由你确认后再删除。

<p align="center">
  <img src="docs/images/zh-CN/workbench-ai-dedup.png" alt="AI 整理本地精准去重界面" width="920" />
</p>

- **相似网站推荐（按需接入）**：选定某个文件夹作为灵感主题，还可以点选其中几条具体书签进一步聚焦方向，让 AI 帮你发掘同类型优质网站。所有候选站点在展示前都会并行做一次真实连通性检查，确认可直达后再呈现给你，看到喜欢的点一下即可收进目标文件夹。

<p align="center">
  <img src="docs/images/zh-CN/workbench-ai-recommend.png" alt="AI 整理相似网站推荐界面" width="920" />
</p>

---

### 7. 全页工作台 —— 死链巡检

收藏夹里存了几年的链接哪些已经打不开、哪些悄悄换了新域名？**死链巡检**支持随时暂停与断点继续，并将检测结果细分为五种清晰稳妥的状态：

- **正常**：可以顺利打开。
- **重定向**：下方直接展示跳转后的新网址，支持逐条确认或「一键替换全部重定向」（顺带合并同文件夹重复项并保留原有访问统计）。
- **失效**：严格仅将明确返回 `HTTP 404` / `410` 的页面标为失效，支持「一键清理全部失效」，杜绝误删好链接。
- **无法确认**：超时、需要登录或仅限内网访问的链接会被温和归类到这里，方便你人工复核。
- **跳过**：本地地址或你选择忽略的重定向。

批量替换或清理前都会自动写入撤回快照，随时可反悔。

<p align="center">
  <img src="docs/images/zh-CN/workbench-health.png" alt="死链巡检五态检测与批量修复界面" width="920" />
</p>

---

### 8. 全页工作台 —— 导入导出与撤回快照

不管是换电脑、在 Chrome / Edge / Firefox 之间互相迁移，还是定期给自己留一份离线备份，都能在这里轻松搞定：

- **导出统一 JSON**：完整导出书签目录、访问统计，并可勾选一并导出外观偏好与站点屏蔽名单。
- **导出 Netscape HTML**：通用标准书签格式，可直接导入任意主流浏览器。
- **无损并集合并（SmartMerge）**：导入来自另一台设备或另一款浏览器的备份时，只补充缺失书签并汇合访问次数，绝不删除你本地已有的任何书签。
- **撤回快照历史**：每次批量删除、去重、死链清理、重定向替换或覆盖导入前都会自动保存一份本地快照（滚动保留 30 天 / 最多 50 批），误操作后点一下「恢复」即可原样找回。

<p align="center">
  <img src="docs/images/zh-CN/workbench-transfer.png" alt="导入导出与撤回快照恢复界面" width="920" />
</p>

---

### 9. 全页工作台 —— 设置与 AI 模型配置

所有常用模型与交互习惯都在这一页清晰管理：

- **主流大模型开箱即选**：内置 **Qwen（千问）**、**Doubao（豆包）**、**DeepSeek**、**OpenAI**、**Claude**、完全离线的 **本地 Ollama** 以及任意 **自定义兼容中转服务**；每家服务商独立保存各自的模型和密钥，配好后点「测试连接」立刻验证是否可用。
- **舒适细节调节**：支持全屏播放自动静默贴顶栏、受限页点击扩展图标直达工作台、呼出热区微调、随时重看新手引导，以及集中管理「站点屏蔽名单」。

<p align="center">
  <img src="docs/images/zh-CN/workbench-settings.png" alt="设置与 AI 模型配置界面" width="920" />
</p>

---

### 10. 新手互动引导页

首次安装扩展后会自动打开 5 步式的新手互动引导页：一步选好浅色/深色主题与界面语言，直接在页面上试拖顶边呼出热区、观看多列展开与快捷入口的交互演示，几秒钟就能顺手上手。之后随时可以从弹窗右上角或工作台左下角重新打开查看。

<p align="center">
  <img src="docs/images/zh-CN/welcome.png" alt="首次安装互动引导页界面" width="920" />
</p>

---

## 快速安装与上手

无需配置开发环境，直接前往 [Releases 页面](https://github.com/XinLinYu/browser-smart-bookmark/releases/latest) 下载打包好的扩展压缩包即可使用：

### Chrome / Microsoft Edge

1. 在 [最新版本发布页](https://github.com/XinLinYu/browser-smart-bookmark/releases/latest) 下载 `browser-smart-bookmark-x.y.z-chrome.zip`，并解压到一个不会被随手删掉的固定文件夹。
2. 在浏览器地址栏打开 `chrome://extensions`（Chrome）或 `edge://extensions`（Edge）。
3. 打开右上角（Chrome）或左侧栏（Edge）的 **开发者模式** 开关。
4. 点击 **加载已解压的扩展程序**，选择刚才解压出来的文件夹即可。
5. 建议在浏览器扩展栏将 **Browser Smart Bookmark** 固定显示，方便随时调整。

### Firefox（桌面端 128+）

1. 在 [最新版本发布页](https://github.com/XinLinYu/browser-smart-bookmark/releases/latest) 下载 `browser-smart-bookmark-x.y.z-firefox.zip`。
2. 在 Firefox 地址栏输入并打开 `about:debugging#/runtime/this-firefox`。
3. 点击 **临时载入附加组件…**，选择刚下载的 `.zip` 文件（或解压后的 `manifest.json`）。
4. 在欢迎引导页或弹窗顶部提示条中点击 **立即授权**，允许扩展访问网页后即可使用贴顶书签栏、死链巡检与模型直连功能。

---

## 快捷键与日常技巧

| 日常操作 | 使用方式 |
| :--- | :--- |
| **呼出贴顶书签栏** | 在任意普通网页将鼠标轻移到窗口最顶边 |
| **一键开关 / 打开工作台** | 按下 `Alt + B`（普通网页开关贴顶栏；新标签页与受限页直达全页工作台） |
| **地址栏快搜书签** | 地址栏输入 `bm` 加空格，接着输入标题、网址、文件夹名或拼音 |
| **后台静默打开网页** | 鼠标中键点击（或按住 `Ctrl` / `Cmd` 点击）任意书签 |
| **并排展开嵌套子文件夹** | 点击子文件夹向旁展开不关父栏，再点一次即可收起 |
| **单条书签快捷操作** | 在贴顶栏右键任意书签，可复制链接、编辑、重置统计或删除 |
| **多列面板顺滑横滚** | 鼠标悬停在多列文件夹面板任意位置直接滚动滚轮 |
| **避开网页自带顶栏** | 点击浏览器工具栏扩展图标 → **当前站点禁用贴顶栏** |

---

## 隐私与本地优先承诺

收藏夹记录着你的工作流与阅读兴趣，我们从设计第一天起就坚持零侵入、全本地：

- **数据 100% 存在本机**：书签本身直接保存在浏览器原生收藏夹中，访问统计、死链结果、撤回快照和个人偏好全部仅存本地浏览器，不设任何云端服务器。
- **无需登录、零追踪、零广告**：不收集任何使用遥测，不向第三方图标服务器泄露你收藏过的域名。
- **你的 AI 密钥绝不外泄**：模型 API Key 单独保存在本地隐私存储中，导出 JSON / HTML 备份时**绝不会**被附带导出。仅当你主动触发 AI 功能时，浏览器才会把对应书签的标题、网址和文件夹名直连发给你自己选定的模型服务商；如果使用 **本地 Ollama**，则全程完全离线运行。

---

## 常见问题

<details>
<summary><strong>安装后会覆盖我的新标签页吗？会和其他新标签页插件冲突吗？</strong></summary>

完全不会。Browser Smart Bookmark 绝不接管浏览器的新标签页，无论你用的是浏览器默认首页还是 Infinity、Tabliss、Momentum 等新标签页插件，都可以和平共存。
</details>

<details>
<summary><strong>按「最近访问」或「最多访问」排序，会把浏览器原来的书签顺序打乱吗？</strong></summary>

不会。智能排序只在展示界面生效，绝不修改浏览器底层书签的实际位置，因此完全不会影响 Chrome、Edge 或 Firefox 自带的跨设备书签同步。
</details>

<details>
<summary><strong>没有 AI API Key 能正常使用吗？</strong></summary>

完全可以！贴顶多列书签栏、常用自动上浮、即时拼音搜索、地址栏 `bm` 快搜、本地精准去重、死链巡检、跨浏览器导入导出与撤回快照全部免费开箱即用，不需要配置任何 AI 模型。只有在使用「AI 语义去重」和「相似网站推荐」时才需要填入你自己的 API Key 或连接本地 Ollama。
</details>

<details>
<summary><strong>为什么在新标签页、扩展商店或浏览器设置页移到顶边没有弹出贴顶栏？</strong></summary>

这是所有现代浏览器的安全限制——浏览器不允许任何扩展向内置系统页（如 `chrome://`、`edge://`、`about:`、新标签页和官方商店页）注入页面浮层。在这些页面里，直接按 `Alt + B`、在地址栏输入 `bm `，或者点一下工具栏图标就能立刻进入全页工作台。
</details>

<details>
<summary><strong>连接本地 Ollama 提示 403 跨域错误怎么办？</strong></summary>

Ollama 默认会拦截来自浏览器扩展的请求。执行以下命令放行扩展来源并重启 Ollama 即可：

```bash
# macOS
launchctl setenv OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"

# Windows (PowerShell)
[Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "chrome-extension://*,moz-extension://*", "User")
```
</details>

---

## 从源码构建与参与贡献

欢迎提交 Issue 反馈问题、提出创意建议或直接提交 Pull Request！

<details>
<summary><strong>开发者本地构建命令与架构文档</strong></summary>

需安装 **Node.js 20+**。

```bash
git clone https://github.com/XinLinYu/browser-smart-bookmark.git
cd browser-smart-bookmark
npm install

npm run dev           # 启动 Chrome / Edge 开发模式
npm run dev:firefox   # 启动 Firefox 开发模式
npm run typecheck     # TypeScript 类型检查
npm run build         # 构建 Chrome / Edge 生产包（.output/chrome-mv3）
npm run build:firefox # 构建 Firefox 生产包（.output/firefox-mv3）
npm run zip           # 打包 Chrome / Edge 安装压缩包
npm run zip:firefox   # 打包 Firefox 安装压缩包
```

- 领域术语表：[GLOSSARY.md](GLOSSARY.md)
- 架构决策记录（ADR）：[docs/adr/](docs/adr/)

</details>

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。如果 Browser Smart Bookmark 让你的日常上网更顺手，欢迎在 GitHub 点一颗 ⭐ Star 支持！
