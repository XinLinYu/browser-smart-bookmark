<div align="center">

<img src="public/icon/128.png" alt="Browser Smart Bookmark" width="80" height="80" />

# Browser Smart Bookmark

**English** &nbsp;·&nbsp; [简体中文](README.zh-CN.md)

**A calm, fast, multi-column bookmark bar that appears only when you reach for it.**<br />
Hover the top edge of any webpage to glide open your native bookmarks — keeps your New Tab untouched, stays 100% local, and includes AI cleanup, dead-link checks, and effortless Chrome / Edge / Firefox transfer.

<p>
  <a href="https://github.com/XinLinYu/browser-smart-bookmark/releases/latest">
    <img src="https://img.shields.io/github/v/release/XinLinYu/browser-smart-bookmark?style=flat-square&color=c26a0a&label=Release" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Browsers-Chrome%20%C2%B7%20Edge%20%C2%B7%20Firefox-1f2937?style=flat-square" alt="Chrome, Edge, Firefox" />
  <img src="https://img.shields.io/badge/Languages-English%20%C2%B7%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-0f766e?style=flat-square" alt="English and Simplified Chinese" />
  <img src="https://img.shields.io/badge/Privacy-100%25%20Local--First-15803d?style=flat-square" alt="100% Local-First" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-4f46e5?style=flat-square" alt="MIT License" />
  </a>
  <a href="https://github.com/XinLinYu/browser-smart-bookmark/stargazers">
    <img src="https://img.shields.io/github/stars/XinLinYu/browser-smart-bookmark?style=flat-square&color=d97706&label=Stars" alt="GitHub Stars" />
  </a>
</p>

<p>
  <a href="#quick-install"><strong>Quick Install</strong></a> &nbsp;·&nbsp;
  <a href="#interface-tour">Interface Tour</a> &nbsp;·&nbsp;
  <a href="#shortcuts--everyday-tips">Shortcuts &amp; Tips</a> &nbsp;·&nbsp;
  <a href="#privacy--local-first">Privacy</a> &nbsp;·&nbsp;
  <a href="#faq">FAQ</a>
</p>

<img src="docs/images/en/topbar-columns.png" alt="Browser Smart Bookmark Hover Top Bar with Multi-Column Folder View" width="960" />

</div>

---

## Why Browser Smart Bookmark?

Standard browser bookmark bars either eat up vertical screen space all day or cram hundreds of saved links into a narrow, endlessly scrolling dropdown menu. Worse, many bookmark extensions hijack your New Tab page or ask you to create a cloud account just to organize your own links.

**Browser Smart Bookmark** works the way bookmarks should:

- **Invisible until you need it** — Keep your browser clean and distraction-free. Glide your cursor to the top edge of any webpage to reveal your bookmark bar; smart movement filtering prevents accidental pop-ups when you're simply switching tabs, and it stays completely quiet during fullscreen videos.
- **Full-height multi-column folders** — Hover a folder and your links spread neatly across columns so you can scan dozens of bookmarks at a glance instead of scrolling forever.
- **Your favorites rise naturally** — Frequently and recently visited links float to the top of folders while leaving your browser's original bookmark order completely untouched—zero sync conflicts across devices.
- **Keeps your New Tab page yours** — Never overrides your homepage or conflicts with other New Tab extensions. Still just a keystroke away anywhere via `Alt + B`, address-bar quick search (`bm `), or the toolbar popup.
- **All-in-one bookmark care** — Clean exact duplicates offline for free, optionally connect your own AI key (or local Ollama) for smart semantic dedup and similar-site discovery, fix broken or redirected links, and move bookmarks cleanly between Chrome, Edge, and Firefox—with automatic undo snapshots before every cleanup.

---

## Interface Tour

Every screen below is captured directly from the live extension.

### 1. Hover Top Bookmark Bar & Multi-Column Folders

Move your cursor gently to the top edge of any webpage to reveal your native bookmarks bar—complete with your pinned links, folders, trailing root folders (such as *Other Bookmarks*), one-click **Bookmark page**, and quick access to the full Workbench.

- **Single-row or multi-row layout**: Scroll smoothly across a compact single strip with your mouse wheel, or let a crowded bar wrap cleanly across multiple rows.
- **Smart sorting without scrambling**: Sort inside folders by *Recency*, *Most Visited*, *Date Added*, or *Native Order* while keeping your browser's underlying bookmark tree untouched.
- **Handy right-click menu**: Open in current or background tab, copy URL, edit title/link inline, reset visit count, or delete with automatic backup.

<p align="center">
  <img src="docs/images/en/topbar-columns.png" alt="Hover Top Bookmark Bar with Multi-Column Folder Panel" width="920" />
</p>

---

### 2. Dark Mode & Side-by-Side Cascading Subfolders

Browser Smart Bookmark adapts automatically to your system theme—or lets you pick **Light** or **Dark** mode anytime.

Inside any folder, clicking a nested subfolder expands it neatly right beside the parent column without collapsing where you were (and automatically flips to the left near the edge of your screen). Click the same subfolder again to fold it cleanly away.

<p align="center">
  <img src="docs/images/en/topbar-dark.png" alt="Dark Mode Top Bar with Cascading Subfolder Panel" width="920" />
</p>

---

### 3. Instant Multi-Column Search & Pinyin Support

Switch the top-left search slot between a compact **Icon Only** button and a **Pinned Input** bar. As you type, matching bookmarks appear immediately in a wide multi-column grid with folder paths and visit counts—supporting titles, URLs, folder names, and Chinese Pinyin / initials.

Need to jump to a bookmark from your New Tab page or a restricted browser page? Type `bm ` in the browser address bar to search right from the Omnibox, or press `Alt + B` anywhere.

<p align="center">
  <img src="docs/images/en/topbar-search.png" alt="Instant Multi-Column Search in Top Bar" width="920" />
</p>

---

### 4. Toolbar Popup — Quick Controls & Live Hotzone Tuning

Click the extension icon in your browser toolbar whenever you want quick, everyday adjustments without leaving the page you're reading:

- **One-click page actions**: Save the current page or mute the top bookmark bar on sites that already have their own top toolbar (such as Figma, Miro, or Excalidraw).
- **Layout & feel**: Switch search style, single/multi-row bar, folder sort order, and trigger sensitivity (*Fast*, *Standard*, or *Steady*).
- **Live Trigger Hotzone sliders**: Drag the top height (`2–32 px`) and horizontal width (`20–100%`) sliders and preview the exact active zone live along the top edge of your webpage.
- **Instant Theme & Language**: Switch between *System / Light / Dark* and *Auto / English / 简体中文* on the fly.

<p align="center">
  <img src="docs/images/en/popup.png" alt="Browser Smart Bookmark Toolbar Popup" width="340" />
</p>

---

### 5. Full-Page Workbench — Multi-Column Library

Press `Alt + B` on a New Tab / restricted page or click the grid icon to open the spacious **Full Workbench**.

The **Library** view gives you a full folder tree on the left (automatically labeling *Account* and *Local* roots if your browser has both), instant search and sorting across the top, and an airy multi-column bookmark grid for effortless browsing, editing, and cleanup with one-click Undo.

<p align="center">
  <img src="docs/images/en/workbench-library.png" alt="Full-Page Workbench Multi-Column Library" width="920" />
</p>

---

### 6. Full-Page Workbench — AI Studio (Dedup & Recommendations)

Keep a growing bookmark collection tidy without manual busywork across three dedicated tabs:

- **Local Exact Dedup (100% Free & Offline)**: Automatically ignores noisy tracking parameters (like `?utm_source=...` or `?ref=...`) to uncover true duplicates across every folder in milliseconds. Choose which copy to keep, merge visit stats together, and clean up in one click—zero AI tokens required.
- **AI Semantic Dedup (Optional)**: Connect your own AI provider to find different URLs that point to the same tool, outdated mirror, or overlapping docs. Large libraries run in resumable batches with live progress and reasoning, and nothing is ever deleted until you review and confirm.

<p align="center">
  <img src="docs/images/en/workbench-ai-dedup.png" alt="AI Studio Local Exact Duplicate Cleaner" width="920" />
</p>

- **Similar Site Recommendations (Optional)**: Pick any folder—and optionally click specific bookmarks inside it to sharpen the focus—then let AI suggest genuinely related websites. Every candidate is live-checked for reachability before it's shown to you, so you can save winners straight into your folder with one click.

<p align="center">
  <img src="docs/images/en/workbench-ai-recommend.png" alt="AI Studio Similar Site Recommendations" width="920" />
</p>

---

### 7. Full-Page Workbench — Link Health Check

Stop clicking stale bookmarks only to hit dead ends. **Link Health** scans your library (with pause & resume support) and sorts every link into five honest, clear statuses:

- **Alive** — Opens cleanly with no issues.
- **Redirected** — Shows the new destination URL right underneath so you can update individual links or **Replace all Redirected** in one click (automatically merging duplicates and preserving visit counts).
- **Dead** — Reserved strictly for confirmed `HTTP 404` and `410` responses so you never accidentally delete a working site.
- **Uncertain** — Timeouts, intranet pages, or login-walled sites stay safely flagged for manual review instead of being treated as dead.
- **Skipped** — Local or explicitly ignored links.

Every batch cleanup automatically saves an undo snapshot first.

<p align="center">
  <img src="docs/images/en/workbench-health.png" alt="Link Health Five-State Scanner and Cleaner" width="920" />
</p>

---

### 8. Full-Page Workbench — Cross-Browser Import / Export & Undo Snapshots

Switching between Chrome, Edge, and Firefox—or keeping a local backup—is effortless:

- **Unified JSON**: Exports your complete bookmark tree, visit statistics, and optionally your appearance preferences and Muted Sites list.
- **Netscape HTML**: Compatible with every major browser's standard bookmark import and export.
- **SmartMerge (Lossless Union)**: Combines bookmarks and visit counts from another browser without ever deleting anything you already have locally.
- **Protected Overwrite & Rolling Undo Snapshots**: Every bulk deletion, deduplication, redirect replacement, or overwrite saves a local recovery snapshot (retaining up to 50 snapshots over 30 days) so you can restore your exact folders and bookmarks in one click.

<p align="center">
  <img src="docs/images/en/workbench-transfer.png" alt="Cross-Browser Import, Export, and Undo Snapshot History" width="920" />
</p>

---

### 9. Full-Page Workbench — Settings & AI Model Setup

Configure everything from one calm, transparent page:

- **Pick your AI provider**: Built-in presets for **OpenAI**, **Claude**, **DeepSeek**, **Qwen**, **Doubao**, **Local Ollama** (100% offline), and any **Custom** OpenAI-compatible relay—each remembers its own model and key independently, with a one-click **Test Connection** button.
- **Comfort controls**: Silence the top bar during fullscreen video, optionally open the Workbench directly on restricted pages, fine-tune Trigger Hotzone height and width, replay the Getting Started Guide anytime, and manage your **Muted Sites** list.

<p align="center">
  <img src="docs/images/en/workbench-settings.png" alt="Settings, AI Model Providers, Hotzone, and Muted Sites" width="920" />
</p>

---

### 10. Interactive Getting Started Guide

Right after you install the extension, a friendly 5-step interactive guide walks you through picking your theme and language, testing your top-edge hotzone live, exploring multi-column cascading folders, trying quick-access shortcuts, and discovering the Workbench. You can reopen it anytime from the toolbar popup or the Workbench sidebar.

<p align="center">
  <img src="docs/images/en/welcome.png" alt="Interactive Getting Started Guide" width="920" />
</p>

---

## Quick Install

No developer tools needed—grab the ready-to-use package from the [Releases](https://github.com/XinLinYu/browser-smart-bookmark/releases/latest) page:

### Chrome & Microsoft Edge

1. Download `browser-smart-bookmark-x.y.z-chrome.zip` from [Latest Release](https://github.com/XinLinYu/browser-smart-bookmark/releases/latest) and unzip it to a permanent folder.
2. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge) in your address bar.
3. Turn on **Developer mode** in the top-right (Chrome) or left sidebar (Edge).
4. Click **Load unpacked** and select the unzipped folder.
5. Pin **Browser Smart Bookmark** to your toolbar and enjoy!

### Firefox (Desktop 128+)

1. Download `browser-smart-bookmark-x.y.z-firefox.zip` from [Latest Release](https://github.com/XinLinYu/browser-smart-bookmark/releases/latest).
2. Open `about:debugging#/runtime/this-firefox` in Firefox.
3. Click **Load Temporary Add-on…** and pick the downloaded `.zip` (or the `manifest.json` inside the unzipped folder).
4. When prompted on the Welcome screen or popup, click **Grant Access** so the hover bookmark bar, link checks, and AI requests can run smoothly.

---

## Shortcuts & Everyday Tips

| Action | How to do it |
| :--- | :--- |
| **Reveal bookmark bar** | Move your mouse gently to the top edge of any webpage |
| **Toggle bar / open Workbench** | Press `Alt + B` (opens Top Bar on webpages, Full Workbench on New Tab & restricted pages) |
| **Address bar quick search** | Type `bm`, press `Space`, then type a title, URL, folder name, or Pinyin |
| **Open in background tab** | Middle-click (or `Ctrl` / `Cmd` + Click) any bookmark |
| **Keep subfolders open side-by-side** | Click a subfolder to expand beside its parent; click it again to fold back |
| **Quick bookmark actions** | Right-click any bookmark in the Top Bar to copy URL, edit, reset visit stats, or delete |
| **Scroll wide folders smoothly** | Use your mouse wheel anywhere inside a multi-column folder panel |
| **Avoid web app toolbar conflicts** | Click the toolbar icon → **Mute TopBar on this site** |

---

## Privacy & Local-First

Your bookmarks are personal—we treat them that way:

- **100% local storage**: Bookmarks stay in your browser's native bookmark storage; visit counts, link health results, undo snapshots, and settings stay strictly on your device.
- **No accounts, no backend server, no analytics**: Zero telemetry, zero third-party favicon trackers, and zero ads.
- **Your AI key stays yours**: API keys are stored locally in an isolated private slot and are **never** included in JSON/HTML exports. When you choose to run an AI feature, your browser sends only bookmark titles, URLs, and folder names directly to the provider you configured—or stays completely offline with **Local Ollama**.

---

## FAQ

<details>
<summary><strong>Will this replace my New Tab page or break my New Tab extension?</strong></summary>

No. Browser Smart Bookmark never touches your New Tab page and coexists peacefully with your browser's default homepage or any New Tab extension you already love.
</details>

<details>
<summary><strong>Will sorting by "Recency" or "Most Visited" mess up my browser's synced bookmark order?</strong></summary>

Never. Sorting happens strictly in the visual layer—your browser's actual bookmark order is left untouched, so Chrome, Edge, and Firefox cloud sync stay completely calm and conflict-free.
</details>

<details>
<summary><strong>Do I need an AI API key to use Browser Smart Bookmark?</strong></summary>

Not at all. The hover Top Bar, multi-column folders, visit-based sorting, instant Pinyin search, address bar `bm` search, Local Exact Dedup, Link Health Check, cross-browser Import/Export, and Undo Snapshots all work completely free with zero AI configuration. An AI key (or local Ollama) is only needed if you want AI Semantic Dedup or Similar Site Recommendations.
</details>

<details>
<summary><strong>Why doesn't the top bar appear on New Tab, Chrome Web Store, or browser settings pages?</strong></summary>

All modern browsers restrict extensions from injecting overlays onto internal pages (such as `chrome://`, `edge://`, `about:`, New Tab, and extension stores) for security. On those pages, simply press `Alt + B`, type `bm ` in the address bar, or click the toolbar icon to jump straight into the Full Workbench.
</details>

<details>
<summary><strong>How do I connect Local Ollama if I see a 403 error?</strong></summary>

By default, Ollama blocks requests from browser extension origins. Allow extension origins and restart Ollama:

```bash
# macOS
launchctl setenv OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"

# Windows (PowerShell)
[Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "chrome-extension://*,moz-extension://*", "User")
```
</details>

---

## Build from Source & Contributing

Contributions, bug reports, and feature ideas are warmly welcome!

<details>
<summary><strong>Developer build commands & architecture docs</strong></summary>

Requires **Node.js 20+**.

```bash
git clone https://github.com/XinLinYu/browser-smart-bookmark.git
cd browser-smart-bookmark
npm install

npm run dev           # Start Chrome / Edge development build
npm run dev:firefox   # Start Firefox development build
npm run typecheck     # Run TypeScript check
npm run build         # Production Chrome / Edge bundle (.output/chrome-mv3)
npm run build:firefox # Production Firefox bundle (.output/firefox-mv3)
npm run zip           # Package Chrome / Edge zip
npm run zip:firefox   # Package Firefox zip
```

- Domain glossary: [GLOSSARY.md](GLOSSARY.md)
- Architecture Decision Records: [docs/adr/](docs/adr/)

</details>

---

## License

Released under the [MIT License](LICENSE). If Browser Smart Bookmark makes your daily browsing smoother, consider giving it a ⭐ on GitHub!
