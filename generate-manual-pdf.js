#!/usr/bin/env node
/**
 * Generates 操作手册.pdf from 操作手册.md using pdfmake (pure Node.js, no browser)
 * Run once: node generate-manual-pdf.js
 */

"use strict";

const { readFileSync, writeFileSync, existsSync } = require("node:fs");
const path = require("node:path");
const { marked } = require("marked");
const PdfPrinter = require("pdfmake/src/printer");

// ── 1. Extract Chinese font from pdfmake-chinese vfs_fonts.js ──────────────
const FONT_PATH = path.join(__dirname, "方正黑体简体.ttf");

if (!existsSync(FONT_PATH)) {
  console.log("Extracting embedded Chinese font...");
  const vfsRaw = readFileSync(
    path.join(__dirname, "node_modules/pdfmake-chinese/vfs_fonts.js"),
    "utf-8"
  );
  // The file sets `this.pdfMake.vfs = { "方正黑体简体.TTF": "<base64>", ... }`
  const match = vfsRaw.match(/"方正黑体简体\.TTF"\s*:\s*"([A-Za-z0-9+/=]+)"/);
  if (!match) throw new Error("Could not find font data in vfs_fonts.js");
  writeFileSync(FONT_PATH, Buffer.from(match[1], "base64"));
  console.log(`Font written → ${FONT_PATH} (${Math.round(match[1].length * 3 / 4 / 1024)} KB)`);
}

// ── 2. Set up pdfmake printer ───────────────────────────────────────────────
const fonts = {
  Chinese: {
    normal: FONT_PATH,
    bold: FONT_PATH,
    italics: FONT_PATH,
    bolditalics: FONT_PATH
  }
};
const printer = new PdfPrinter(fonts);

// ── 3. Parse markdown into pdfmake content blocks ──────────────────────────
const mdPath = path.join(__dirname, "操作手册.md");
const screenshotPath = path.join(__dirname, "screenshots/01-main.jpg");

const md = readFileSync(mdPath, "utf-8");
const tokens = marked.lexer(md);

const GREEN  = "#3d7a5a";
const DKGREEN = "#1a3a2a";
const BGGREEN = "#3d7a5a";
const BGLIGHT = "#f5f2ee";
const BGROW   = "#f9f7f4";
const MUTED   = "#666666";
const RED     = "#c0392b";
const WHITE   = "#ffffff";
const BORDER  = "#e8e4dd";
const FONT    = "Chinese";

function inlineText(rawText, opts = {}) {
  // Handle **bold**, *italic*, `code` inline
  const parts = [];
  const re = /(\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`)/g;
  let last = 0;
  let m;
  while ((m = re.exec(rawText)) !== null) {
    if (m.index > last) {
      parts.push({ text: rawText.slice(last, m.index), ...opts });
    }
    if (m[2]) {
      parts.push({ text: m[2], bold: true, ...opts });
    } else if (m[3]) {
      parts.push({ text: m[3], italics: true, color: MUTED, ...opts });
    } else if (m[4]) {
      parts.push({ text: m[4], font: FONT, fontSize: opts.fontSize ? opts.fontSize - 1 : 10, color: RED, background: "#f0ece5", ...opts });
    }
    last = m.index + m[0].length;
  }
  if (last < rawText.length) {
    parts.push({ text: rawText.slice(last), ...opts });
  }
  return parts.length === 1 ? parts[0] : { text: parts };
}

function stripLinks(raw) {
  return raw.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\[([^\]]+)\]/g, "$1");
}

function tokenToContent(token) {
  if (token.type === "heading") {
    const raw = stripLinks(token.text);
    if (token.depth === 1) {
      return [
        { text: raw, font: FONT, fontSize: 20, bold: true, color: DKGREEN, margin: [0, 8, 0, 6] },
        { canvas: [{ type: "line", x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 2.5, lineColor: GREEN }] },
        { text: "", margin: [0, 0, 0, 12] }
      ];
    }
    if (token.depth === 2) {
      return {
        table: {
          widths: ["*"],
          body: [[{ text: raw, font: FONT, fontSize: 13, bold: true, color: WHITE, fillColor: BGGREEN, margin: [8, 5, 8, 5] }]]
        },
        layout: "noBorders",
        margin: [0, 20, 0, 8]
      };
    }
    if (token.depth === 3) {
      return {
        text: raw,
        font: FONT,
        fontSize: 12,
        bold: true,
        color: GREEN,
        margin: [0, 12, 0, 4],
        decoration: "underline",
        decorationColor: "#8fbe9e"
      };
    }
    return { text: raw, font: FONT, fontSize: 11, bold: true, margin: [0, 8, 0, 4] };
  }

  if (token.type === "paragraph") {
    const raw = stripLinks(token.text);
    return { ...inlineText(raw, { font: FONT, fontSize: 11, lineHeight: 1.6, color: "#3a3a3a" }), margin: [0, 4, 0, 4] };
  }

  if (token.type === "blockquote") {
    const inner = token.tokens
      ? token.tokens.map((t) => tokenToContent(t)).filter(Boolean).flat()
      : [{ text: stripLinks(token.text), font: FONT, fontSize: 10.5 }];
    return {
      table: {
        widths: [3, "*"],
        body: [[
          { text: "", fillColor: "#c8b99a", border: [false, false, false, false] },
          { stack: inner, fillColor: BGLIGHT, border: [false, false, false, false], margin: [8, 6, 8, 6] }
        ]]
      },
      layout: "noBorders",
      margin: [0, 6, 0, 6]
    };
  }

  if (token.type === "list") {
    const items = token.items.map((item) => {
      const raw = stripLinks(item.text);
      return { ...inlineText(raw, { font: FONT, fontSize: 11, lineHeight: 1.5 }), margin: [0, 1, 0, 1] };
    });
    return token.ordered
      ? { ol: items, font: FONT, margin: [0, 4, 0, 4] }
      : { ul: items, font: FONT, margin: [0, 4, 0, 4] };
  }

  if (token.type === "table") {
    const headerRow = token.header.map((h) => ({
      text: stripLinks(h.text || ""),
      font: FONT,
      fontSize: 10.5,
      bold: true,
      color: WHITE,
      fillColor: "#2e5c42",
      margin: [4, 4, 4, 4]
    }));
    const bodyRows = token.rows.map((row, ri) =>
      row.map((cell) => ({
        text: stripLinks(cell.text || ""),
        font: FONT,
        fontSize: 10.5,
        fillColor: ri % 2 === 1 ? BGROW : WHITE,
        color: "#333",
        margin: [4, 3, 4, 3]
      }))
    );
    const colCount = token.header.length;
    const widths = Array(colCount).fill("*");
    // First col slightly narrower if many cols
    if (colCount >= 3) widths[0] = "auto";
    return {
      table: {
        headerRows: 1,
        widths,
        body: [headerRow, ...bodyRows]
      },
      layout: {
        hLineWidth: (i) => (i === 0 || i === 1 ? 0 : 0.5),
        vLineWidth: () => 0,
        hLineColor: () => BORDER,
        paddingLeft: () => 4,
        paddingRight: () => 4
      },
      margin: [0, 6, 0, 6]
    };
  }

  if (token.type === "code") {
    return {
      table: {
        widths: ["*"],
        body: [[{
          text: token.text,
          font: FONT,
          fontSize: 10,
          color: "#d4d4d4",
          fillColor: "#1e1e1e",
          margin: [10, 8, 10, 8],
          lineHeight: 1.5,
          preserveLeadingSpaces: true
        }]]
      },
      layout: "noBorders",
      margin: [0, 6, 0, 6]
    };
  }

  if (token.type === "hr") {
    return {
      canvas: [{ type: "line", x1: 0, y1: 4, x2: 515, y2: 4, lineWidth: 0.5, lineColor: "#ddd" }],
      margin: [0, 10, 0, 10]
    };
  }

  if (token.type === "space") {
    return { text: "", margin: [0, 4, 0, 0] };
  }

  return null;
}

// Build content array
const content = [];

// Optional screenshot at the top of the manual section (after the H1 title tokens)
let screenshotInserted = false;

for (const token of tokens) {
  const c = tokenToContent(token);
  if (!c) continue;

  if (Array.isArray(c)) {
    content.push(...c);
  } else {
    content.push(c);
  }

  // Insert screenshot right after the first H1
  if (!screenshotInserted && token.type === "heading" && token.depth === 1) {
    if (existsSync(screenshotPath)) {
      const imgData = "data:image/jpeg;base64," + readFileSync(screenshotPath).toString("base64");
      content.push({
        image: imgData,
        width: 480,
        margin: [0, 8, 0, 16],
        alignment: "center"
      });
    }
    screenshotInserted = true;
  }
}

// ── 4. Build doc definition ─────────────────────────────────────────────────
const docDefinition = {
  pageSize: "A4",
  pageMargins: [50, 60, 45, 60],
  defaultStyle: { font: FONT, fontSize: 11, lineHeight: 1.6 },
  header: (page) => page === 1 ? null : {
    text: "AI自动排版公众号文章 · 操作手册 V2.0",
    font: FONT,
    fontSize: 9,
    color: "#999",
    alignment: "center",
    margin: [0, 18, 0, 0]
  },
  footer: (page, pages) => ({
    text: `第 ${page} 页，共 ${pages} 页`,
    font: FONT,
    fontSize: 9,
    color: "#999",
    alignment: "center",
    margin: [0, 0, 0, 16]
  }),
  content
};

// ── 5. Generate PDF ─────────────────────────────────────────────────────────
console.log("Generating PDF...");
const pdfDoc = printer.createPdfKitDocument(docDefinition);
const chunks = [];
pdfDoc.on("data", (chunk) => chunks.push(chunk));
pdfDoc.on("end", () => {
  const pdfBuffer = Buffer.concat(chunks);
  const pdfPath = path.join(__dirname, "操作手册.pdf");
  writeFileSync(pdfPath, pdfBuffer);
  console.log(`Done → ${pdfPath}  (${Math.round(pdfBuffer.length / 1024)} KB)`);
});
pdfDoc.end();
