import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT_DIR = join(ROOT, 'docs', 'store-assets');

const BRAND_ICON_SVG = `<svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect width="128" height="128" rx="28" fill="#141922" />
  <polygon points="28,26 56,26 56,101 42,81 28,101" fill="#f59e0b" />
  <rect x="67" y="26" width="33" height="19" fill="#f4f6fa" />
  <rect x="67" y="54" width="33" height="19" fill="#f4f6fa" />
  <rect x="67" y="82" width="25" height="19" fill="#f4f6fa" />
</svg>`;

const SLIDES = {
  en: [
    {
      out: 'en/01-topbar-columns.png',
      src: 'docs/images/en/topbar-columns.png',
      theme: 'light',
      title: 'Hover the Top Edge. See Every Bookmark at Once.',
      subtitle: 'Hidden while you read. Multi-column folders slide out cleanly with visit-frequency sorting.',
    },
    {
      out: 'en/02-dark-cascade.png',
      src: 'docs/images/en/topbar-dark.png',
      theme: 'dark',
      title: 'Adaptive Dark Mode & Side-by-Side Subfolders',
      subtitle: 'Expand nested folders side-by-side without closing parent columns or overriding your new tab.',
    },
    {
      out: 'en/03-instant-search.png',
      src: 'docs/images/en/topbar-search.png',
      theme: 'light',
      title: 'Instant Multi-Column Search Across All Folders',
      subtitle: 'Filter by title, URL, folder path, or pinyin in milliseconds — or type "bm" in the address bar.',
    },
    {
      out: 'en/04-workbench-library.png',
      src: 'docs/images/en/workbench-library.png',
      theme: 'light',
      title: 'Full-Page Workbench for Effortless Organization',
      subtitle: 'Press Alt+B anywhere to browse, drag-and-drop, and protect private links with Privacy Mask.',
    },
    {
      out: 'en/05-ai-dedup.png',
      src: 'docs/images/en/workbench-ai-dedup.png',
      theme: 'light',
      title: 'Offline Deduplication, Health Checks & BYOK AI',
      subtitle: '100% local-first with automatic undo snapshots, dead-link scanning, and optional BYOK AI.',
    },
  ],
  'zh-CN': [
    {
      out: 'zh-CN/01-topbar-columns.png',
      src: 'docs/images/zh-CN/topbar-columns.png',
      theme: 'light',
      title: '移至顶边即刻滑出，满屏多列一眼扫完',
      subtitle: '平时完全隐身，悬停展开多列文件夹并按访问频率自然上浮，不改动原生书签顺序。',
    },
    {
      out: 'zh-CN/02-dark-cascade.png',
      src: 'docs/images/zh-CN/topbar-dark.png',
      theme: 'dark',
      title: '自适应深色模式与并排级联子面板',
      subtitle: '点击嵌套子文件夹向旁展开不关父栏，绝不接管新标签页，与任意主页扩展和平共存。',
    },
    {
      out: 'zh-CN/03-instant-search.png',
      src: 'docs/images/zh-CN/topbar-search.png',
      theme: 'light',
      title: '贴顶即时检索，原生支持中文拼音与首字母',
      subtitle: '毫秒级过滤标题、网址与目录路径，在受限页面也可地址栏输入 bm 随时直达。',
    },
    {
      out: 'zh-CN/04-workbench-library.png',
      src: 'docs/images/zh-CN/workbench-library.png',
      theme: 'light',
      title: '全页多列工作台，拖拽整理与隐私伪装',
      subtitle: '任意页面按 Alt+B 打开大视野目录树，支持自由拖拽合并建夹与本地双轨鉴权隐私伪装。',
    },
    {
      out: 'zh-CN/05-ai-dedup.png',
      src: 'docs/images/zh-CN/workbench-ai-dedup.png',
      theme: 'light',
      title: '离线精准去重、死链巡检与 BYOK 智能整理',
      subtitle: '100% 本地优先并自动保留撤回快照，按需直连自有大模型或本地 Ollama，零云端上传。',
    },
  ],
};

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);

  for (const bin of candidates) {
    if (existsSync(bin)) {
      return bin;
    }
  }
  throw new Error('Could not find Chrome or Edge binary. Set CHROME_PATH and retry.');
}

function escapeHtml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildSlideHtml({ srcPath, theme, title, subtitle, lang }) {
  const isDark = theme === 'dark';
  const imgDataUri = `data:image/png;base64,${readFileSync(srcPath).toString('base64')}`;
  const fontFamily =
    lang === 'zh-CN'
      ? "'Microsoft YaHei UI', 'PingFang SC', 'Segoe UI', sans-serif"
      : "'Segoe UI', -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";

  return `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="UTF-8" />
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        width: 1280px;
        height: 800px;
        overflow: hidden;
        font-family: ${fontFamily};
        -webkit-font-smoothing: antialiased;
        background: ${
          isDark
            ? 'radial-gradient(circle at 82% 8%, rgba(245, 158, 11, 0.16), transparent 42%), linear-gradient(155deg, #0d1118 0%, #161c28 100%)'
            : 'radial-gradient(circle at 84% 6%, rgba(245, 158, 11, 0.14), transparent 44%), linear-gradient(155deg, #f8f5ee 0%, #ede6d8 100%)'
        };
        color: ${isDark ? '#f4f6fa' : '#141922'};
      }
      .canvas {
        width: 1280px;
        height: 800px;
        padding: 32px 52px 24px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 20px;
      }
      .header {
        width: 100%;
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 24px;
      }
      .copy {
        max-width: 960px;
      }
      h1 {
        font-size: ${lang === 'zh-CN' ? '33px' : '32px'};
        font-weight: 700;
        line-height: 1.2;
        letter-spacing: ${lang === 'zh-CN' ? '-0.01em' : '-0.025em'};
        color: ${isDark ? '#f8fafc' : '#141922'};
      }
      p {
        margin-top: 6px;
        font-size: 16.5px;
        line-height: 1.45;
        color: ${isDark ? '#9aa5b8' : '#57534e'};
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-shrink: 0;
        padding-top: 4px;
      }
      .brand svg {
        width: 34px;
        height: 34px;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
      }
      .brand span {
        font-size: 14px;
        font-weight: 600;
        letter-spacing: -0.01em;
        color: ${isDark ? '#cbd5e1' : '#3f3b35'};
      }
      .stage-wrap {
        flex: 1;
        min-height: 0;
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .stage {
        height: 100%;
        max-width: 100%;
        border-radius: 14px;
        overflow: hidden;
        background: ${isDark ? '#11151d' : '#ffffff'};
        border: 1px solid ${isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(20, 25, 34, 0.11)'};
        box-shadow: ${
          isDark
            ? '0 24px 60px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.04)'
            : '0 22px 52px rgba(20, 25, 34, 0.14), 0 4px 14px rgba(20, 25, 34, 0.06)'
        };
      }
      .stage img {
        display: block;
        height: 100%;
        width: auto;
        max-width: 100%;
      }
    </style>
  </head>
  <body>
    <div class="canvas">
      <div class="header">
        <div class="copy">
          <h1>${escapeHtml(title)}</h1>
          <p>${escapeHtml(subtitle)}</p>
        </div>
        <div class="brand">
          ${BRAND_ICON_SVG}
          <span>Browser Smart Bookmark</span>
        </div>
      </div>
      <div class="stage-wrap">
        <div class="stage">
          <img src="${imgDataUri}" alt="" />
        </div>
      </div>
    </div>
  </body>
</html>`;
}

function buildPromoHtml(lang) {
  const isZh = lang === 'zh-CN';
  const fontFamily = isZh
    ? "'Microsoft YaHei UI', 'PingFang SC', 'Segoe UI', sans-serif"
    : "'Segoe UI', -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
  const subtitle = isZh ? '多列贴顶书签栏 · 100% 本地优先' : 'Multi-Column TopBar · Local-First';

  return `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="UTF-8" />
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        width: 440px;
        height: 280px;
        overflow: hidden;
        font-family: ${fontFamily};
        -webkit-font-smoothing: antialiased;
        background:
          radial-gradient(circle at 86% 16%, rgba(245, 158, 11, 0.28), transparent 46%),
          radial-gradient(circle at 12% 92%, rgba(245, 158, 11, 0.12), transparent 40%),
          linear-gradient(145deg, #10151e 0%, #1b2231 100%);
        color: #f8fafc;
      }
      .tile {
        width: 440px;
        height: 280px;
        padding: 32px 34px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        position: relative;
      }
      .top-bar-hint {
        position: absolute;
        top: 0;
        left: 34px;
        right: 34px;
        height: 4px;
        border-radius: 0 0 4px 4px;
        background: linear-gradient(90deg, #f59e0b 0%, rgba(245, 158, 11, 0.25) 100%);
      }
      .icon-wrap {
        width: 72px;
        height: 72px;
        border-radius: 17px;
        box-shadow: 0 12px 28px rgba(0, 0, 0, 0.42), 0 0 0 1px rgba(255, 255, 255, 0.12);
        overflow: hidden;
      }
      .icon-wrap svg {
        display: block;
        width: 72px;
        height: 72px;
      }
      h1 {
        font-size: 27px;
        font-weight: 700;
        line-height: 1.15;
        letter-spacing: -0.02em;
        color: #ffffff;
      }
      p {
        margin-top: 8px;
        font-size: 15px;
        font-weight: 500;
        color: #cbd5e1;
      }
    </style>
  </head>
  <body>
    <div class="tile">
      <div class="top-bar-hint"></div>
      <div class="icon-wrap">${BRAND_ICON_SVG}</div>
      <div>
        <h1>Browser Smart Bookmark</h1>
        <p>${escapeHtml(subtitle)}</p>
      </div>
    </div>
  </body>
</html>`;
}

function buildEdgeLogoHtml() {
  return `<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        width: 300px;
        height: 300px;
        overflow: hidden;
        background: transparent;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      svg {
        display: block;
        width: 300px;
        height: 300px;
      }
    </style>
  </head>
  <body>${BRAND_ICON_SVG}</body>
</html>`;
}

function makeCrcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterByte(filter, val, left, up, upLeft) {
  if (filter === 0) return val;
  if (filter === 1) return (val + left) & 0xff;
  if (filter === 2) return (val + up) & 0xff;
  if (filter === 3) return (val + ((left + up) >> 1)) & 0xff;
  if (filter === 4) return (val + paethPredictor(left, up, upLeft)) & 0xff;
  throw new Error(`Unknown PNG filter type: ${filter}`);
}

function convertPngTo24BitRgb(pngBuffer) {
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset < pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii');
    const data = pngBuffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      continue;
    }
    if (type === 'IDAT') {
      idatChunks.push(data);
      continue;
    }
    if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format (bitDepth=${bitDepth}, colorType=${colorType})`);
  }
  if (colorType === 2) {
    return pngBuffer;
  }

  const raw = inflateSync(Buffer.concat(idatChunks));
  const bpp = 4;
  const stride = width * bpp;
  const rgba = Buffer.alloc(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;

    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? rgba[rowOut + x - bpp] : 0;
      const up = y > 0 ? rgba[rowOut - stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? rgba[rowOut - stride + x - bpp] : 0;
      rgba[rowOut + x] = unfilterByte(filter, raw[rowIn + x], left, up, upLeft);
    }
  }

  const rgbStride = width * 3;
  const rgbRows = Buffer.alloc(height * (rgbStride + 1));

  for (let y = 0; y < height; y++) {
    const srcRow = y * stride;
    const dstRow = y * (rgbStride + 1);
    rgbRows[dstRow] = 0;
    for (let x = 0; x < width; x++) {
      rgbRows[dstRow + 1 + x * 3] = rgba[srcRow + x * 4];
      rgbRows[dstRow + 1 + x * 3 + 1] = rgba[srcRow + x * 4 + 1];
      rgbRows[dstRow + 1 + x * 3 + 2] = rgba[srcRow + x * 4 + 2];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB (24-bit, no alpha)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(rgbRows, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderHtmlToPng({ browserBin, workDir, html, outputPath, width, height, stripAlpha, transparentBg }) {
  const htmlPath = join(workDir, 'render.html');
  writeFileSync(htmlPath, html, 'utf8');
  mkdirSync(dirname(outputPath), { recursive: true });

  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--window-size=${width},${height}`,
    `--screenshot=${outputPath}`,
  ];
  if (transparentBg) {
    args.push('--default-background-color=00000000');
  }
  args.push(pathToFileURL(htmlPath).href);

  execFileSync(browserBin, args, { stdio: 'ignore' });

  if (stripAlpha) {
    const rgb = convertPngTo24BitRgb(readFileSync(outputPath));
    writeFileSync(outputPath, rgb);
  }
}

function main() {
  const browserBin = findBrowserExecutable();
  const workDir = mkdtempSync(join(tmpdir(), 'bsb-store-assets-'));

  try {
    for (const [lang, slides] of Object.entries(SLIDES)) {
      for (const slide of slides) {
        const html = buildSlideHtml({
          srcPath: join(ROOT, slide.src),
          theme: slide.theme,
          title: slide.title,
          subtitle: slide.subtitle,
          lang,
        });
        const outputPath = join(OUTPUT_DIR, slide.out);
        renderHtmlToPng({
          browserBin,
          workDir,
          html,
          outputPath,
          width: 1280,
          height: 800,
          stripAlpha: true,
          transparentBg: false,
        });
        console.log(`Generated ${slide.out}`);
      }
    }

    for (const lang of ['en', 'zh-CN']) {
      const outName = `promo-small-440x280-${lang}.png`;
      renderHtmlToPng({
        browserBin,
        workDir,
        html: buildPromoHtml(lang),
        outputPath: join(OUTPUT_DIR, outName),
        width: 440,
        height: 280,
        stripAlpha: true,
        transparentBg: false,
      });
      console.log(`Generated ${outName}`);
    }

    renderHtmlToPng({
      browserBin,
      workDir,
      html: buildEdgeLogoHtml(),
      outputPath: join(OUTPUT_DIR, 'edge-logo-300x300.png'),
      width: 300,
      height: 300,
      stripAlpha: false,
      transparentBg: true,
    });
    console.log('Generated edge-logo-300x300.png');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main();
