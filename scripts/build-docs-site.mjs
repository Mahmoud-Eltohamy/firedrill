import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const repoRoot = process.cwd();
const docsRoot = path.join(repoRoot, "docs");
const outputRoot = path.join(repoRoot, "public");
const orderedSources = [
  "docs/index.md",
  "docs/mission-vision.md",
  "docs/ai-safety-and-fairness.md",
  "docs/firefox-extension-ui.md",
  "docs/demos-and-examples.md",
  "README.md",
  "docs/repository-architecture.md",
  "docs/webmcp-readiness.md",
];

function slugify(filePath) {
  const normalized = filePath.replaceAll("\\", "/");
  if (normalized === "docs/index.md") {
    return "index.html";
  }
  if (normalized === "README.md") {
    return "readme.html";
  }
  return `${path.basename(filePath, ".md")}.html`;
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeHref(href) {
  if (href.startsWith("../examples/")) {
    return href.slice(3);
  }
  if (href.startsWith("examples/")) {
    return href;
  }
  if (href.startsWith("../policy-packs/")) {
    return href.slice(3);
  }
  if (href.startsWith("policy-packs/")) {
    return href;
  }
  if (href === "README.md" || href === "../README.md") {
    return "readme.html";
  }
  if (href.endsWith(".md")) {
    return `${path.basename(href, ".md")}.html`;
  }
  return href;
}

// README lives at the repo root and references `docs/images/*`, while pages in
// `docs/` reference `images/*`. Both are emitted next to the copied `images/`
// folder at the site root, so collapse the README form to match.
function normalizeImageSrc(src) {
  if (src.startsWith("docs/images/")) {
    return src.slice("docs/".length);
  }
  return src;
}

function renderInline(text) {
  let index = 0;
  let html = "";

  while (index < text.length) {
    if (text[index] === "`") {
      const closing = text.indexOf("`", index + 1);
      if (closing !== -1) {
        html += `<code>${escapeHtml(text.slice(index + 1, closing))}</code>`;
        index = closing + 1;
        continue;
      }
    }

    if (text[index] === "!" && text[index + 1] === "[") {
      const labelEnd = text.indexOf("]", index + 2);
      const openParen = text.indexOf("(", labelEnd);
      const closeParen = text.indexOf(")", openParen);
      if (labelEnd !== -1 && openParen === labelEnd + 1 && closeParen !== -1) {
        const label = text.slice(index + 2, labelEnd);
        const src = text.slice(openParen + 1, closeParen);
        html += `<img src="${escapeHtml(normalizeImageSrc(src))}" alt="${escapeHtml(label)}" loading="lazy" />`;
        index = closeParen + 1;
        continue;
      }
    }

    if (text[index] === "[") {
      const labelEnd = text.indexOf("]", index + 1);
      const openParen = text.indexOf("(", labelEnd);
      const closeParen = text.indexOf(")", openParen);
      if (labelEnd !== -1 && openParen === labelEnd + 1 && closeParen !== -1) {
        const label = text.slice(index + 1, labelEnd);
        const href = text.slice(openParen + 1, closeParen);
        html += `<a href="${escapeHtml(normalizeHref(href))}">${escapeHtml(label)}</a>`;
        index = closeParen + 1;
        continue;
      }
    }

    html += escapeHtml(text[index]);
    index += 1;
  }

  return html;
}

function renderMarkdown(markdown) {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const html = [];
  let paragraph = [];
  let listMode = null;
  let inCodeBlock = false;
  let codeFenceLanguage = "";
  let codeLines = [];
  let quoteLines = [];

  function isTableSeparator(line) {
    return /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(line.trim());
  }

  function isTableRow(line) {
    const trimmed = line.trim();
    return trimmed.includes("|") && !trimmed.startsWith("#");
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith("|")) {
      trimmed = trimmed.slice(1);
    }
    if (trimmed.endsWith("|")) {
      trimmed = trimmed.slice(0, -1);
    }
    return trimmed.split("|").map((cell) => cell.trim());
  }

  function flushParagraph() {
    if (paragraph.length === 0) {
      return;
    }
    html.push(`<p>${renderInline(paragraph.join(" "))}</p>`);
    paragraph = [];
  }

  function closeList() {
    if (!listMode) {
      return;
    }
    html.push(listMode === "ol" ? "</ol>" : "</ul>");
    listMode = null;
  }

  function flushCodeBlock() {
    const languageClass = codeFenceLanguage ? ` class="language-${escapeHtml(codeFenceLanguage)}"` : "";
    html.push(`<pre><code${languageClass}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
    inCodeBlock = false;
    codeFenceLanguage = "";
    codeLines = [];
  }

  function flushQuote() {
    if (quoteLines.length === 0) {
      return;
    }
    html.push(`<blockquote>${renderInline(quoteLines.join(" "))}</blockquote>`);
    quoteLines = [];
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (line.startsWith("```")) {
      flushParagraph();
      closeList();
      flushQuote();
      if (inCodeBlock) {
        flushCodeBlock();
      } else {
        inCodeBlock = true;
        codeFenceLanguage = line.slice(3).trim();
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const quoteMatch = /^>\s?(.*)$/.exec(line);
    if (quoteMatch) {
      flushParagraph();
      closeList();
      quoteLines.push(quoteMatch[1].trim());
      continue;
    }

    flushQuote();

    if (line.trim() === "") {
      flushParagraph();
      closeList();
      continue;
    }

    if (isTableRow(line) && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      flushParagraph();
      closeList();
      const headerCells = splitTableRow(line);
      const bodyRows = [];
      index += 2;

      while (index < lines.length && isTableRow(lines[index]) && !isTableSeparator(lines[index])) {
        bodyRows.push(splitTableRow(lines[index]));
        index += 1;
      }

      index -= 1;

      const headerHtml = headerCells.map((cell) => `<th>${renderInline(cell)}</th>`).join("");
      const bodyHtml = bodyRows
        .map((row) => `<tr>${row.map((cell) => `<td>${renderInline(cell)}</td>`).join("")}</tr>`)
        .join("\n");

      html.push(
        `<div class="table-wrap"><table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`,
      );
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line);
    if (headingMatch) {
      flushParagraph();
      closeList();
      const level = headingMatch[1].length;
      html.push(`<h${level}>${renderInline(headingMatch[2].trim())}</h${level}>`);
      continue;
    }

    const unorderedMatch = /^[-*]\s+(.+)$/.exec(line);
    if (unorderedMatch) {
      flushParagraph();
      if (listMode !== "ul") {
        closeList();
        html.push("<ul>");
        listMode = "ul";
      }
      html.push(`<li>${renderInline(unorderedMatch[1].trim())}</li>`);
      continue;
    }

    const orderedMatch = /^\d+\.\s+(.+)$/.exec(line);
    if (orderedMatch) {
      flushParagraph();
      if (listMode !== "ol") {
        closeList();
        html.push("<ol>");
        listMode = "ol";
      }
      html.push(`<li>${renderInline(orderedMatch[1].trim())}</li>`);
      continue;
    }

    closeList();
    paragraph.push(line.trim());
  }

  flushParagraph();
  closeList();
  flushQuote();
  if (inCodeBlock) {
    flushCodeBlock();
  }

  return html.join("\n");
}

function extractTitle(markdown, fallbackTitle) {
  const match = markdown.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : fallbackTitle;
}

function extractLead(markdown) {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (
      !trimmed ||
      trimmed.startsWith("#") ||
      trimmed.startsWith("- ") ||
      /^\d+\./.test(trimmed) ||
      trimmed.startsWith("```")
    ) {
      continue;
    }
    return trimmed;
  }
  return "Documentation for the FireDrill open-source verification project, Firefox workflow, and browser tooling.";
}

function getEyebrow(sourcePath) {
  if (sourcePath === "README.md") {
    return "Repository Guide";
  }
  if (sourcePath.endsWith("index.md")) {
    return "Documentation Hub";
  }
  if (sourcePath.includes("mission-vision")) {
    return "Mission And Vision";
  }
  if (sourcePath.includes("ai-safety-and-fairness")) {
    return "AI Safety";
  }
  if (sourcePath.includes("firefox-extension-ui")) {
    return "Firefox UI";
  }
  if (sourcePath.includes("demos-and-examples")) {
    return "Examples";
  }
  if (sourcePath.includes("architecture")) {
    return "System Design";
  }
  if (sourcePath.includes("demo-modes")) {
    return "Demo Coverage";
  }
  if (sourcePath.includes("webmcp")) {
    return "WebMCP";
  }
  return "FireDrill Docs";
}

function renderQuickFacts(sourcePath) {
  let facts = [
    { label: "Project focus", value: "AI reliability, security, and validation" },
    { label: "Audit coverage", value: "5 verification phases" },
    { label: "Evidence", value: "HTML and JSON report artifacts" },
  ];

  if (sourcePath === "README.md") {
    facts = [
      { label: "Architecture", value: "Reusable framework plus demo target" },
      { label: "Audit coverage", value: "5 verification phases" },
      { label: "Verifier surfaces", value: "CLI, HTTP, Firefox, and WebMCP-ready" },
    ];
  } else if (sourcePath.includes("mission-vision")) {
    facts = [
      { label: "Public-interest scope", value: "Open web, human agency, and trust" },
      { label: "Audience", value: "Reviewers, engineers, and program stakeholders" },
      { label: "Demo model", value: "Passing and failing evidence side by side" },
    ];
  } else if (sourcePath.includes("firefox-extension-ui")) {
    facts = [
      { label: "Firefox surfaces", value: "Popup, DevTools, Inspector, and sidebar" },
      { label: "UI coverage", value: "Audit, Tools, Events, Author, Conformance, Settings" },
      { label: "Evidence", value: "Live verifier findings plus screenshots" },
    ];
  } else if (sourcePath.includes("demos-and-examples")) {
    facts = [
      { label: "Use case coverage", value: "CLI, Firefox, policy, pilot, trend, and benchmark flows" },
      { label: "Sample inputs", value: "Population and external benchmark JSON files" },
      { label: "Audience", value: "Operators, reviewers, and contributors" },
    ];
  } else if (sourcePath.includes("architecture")) {
    facts = [
      { label: "Core split", value: "Framework, demo, extension, and tests" },
      { label: "Integration paths", value: "CLI, HTTP, Firefox, and WebMCP-ready" },
      { label: "Outputs", value: "Repeatable artifacts for review" },
    ];
  } else if (sourcePath.includes("webmcp")) {
    facts = [
      { label: "Standards posture", value: "Readiness without premature assumptions" },
      { label: "Tooling scope", value: "Catalog, metadata, and verifier exposure" },
      { label: "Why it matters", value: "Safer browser-native tool discovery" },
    ];
  }

  return facts
    .map(
      (fact) =>
        `<div class="stat-card"><span class="stat-value">${escapeHtml(fact.value)}</span><span class="stat-label">${escapeHtml(fact.label)}</span></div>`,
    )
    .join("");
}

function renderCombinedDocumentation(pages) {
  const combinedPages = pages.filter((page) => page.outputFile !== "index.html");
  const sections = combinedPages
    .map((page) => {
      const sectionId = path.basename(page.outputFile, ".html");
      return `<section class="combined-doc" id="${escapeHtml(sectionId)}">
        <div class="combined-header">
          <span class="toolbar-chip">${escapeHtml(getEyebrow(page.sourcePath))}</span>
          <a class="source-link" href="${escapeHtml(page.outputFile)}">Open standalone page</a>
        </div>
        <div class="combined-body">
${page.bodyHtml}
        </div>
      </section>`;
    })
    .join("\n");

  return `<section class="combined-shell">
    <div class="section-heading">
      <span class="section-kicker">All-in-one brief</span>
      <h2>Everything in one HTML view</h2>
    </div>
    <p class="combined-intro">This page combines the non-technical case for the project with the implementation detail behind it, so reviewers, program stakeholders, and engineers can all work from the same evidence.</p>
    ${sections}
  </section>`;
}

function renderTopbarLinks(currentPage) {
  const links = [
    { label: "Overview", href: "index.html" },
    { label: "Mission", href: "mission-vision.html" },
    { label: "Safety", href: "ai-safety-and-fairness.html" },
    { label: "Firefox UI", href: "firefox-extension-ui.html" },
    { label: "Examples", href: "demos-and-examples.html" },
    { label: "Architecture", href: "repository-architecture.html" },
    { label: "WebMCP", href: "webmcp-readiness.html" },
  ];

  return links
    .map((link) => {
      const activeClass = currentPage.outputFile === link.href ? ' class="active-tab"' : "";
      return `<a${activeClass} href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`;
    })
    .join("\n");
}

function renderPage({ page, pages }) {
  const navigation = pages
    .map((item) => {
      const activeClass = item.outputFile === page.outputFile ? ' class="active"' : "";
      return `<li><a${activeClass} href="${escapeHtml(item.outputFile)}">${escapeHtml(item.title)}</a></li>`;
    })
    .join("\n");

  const heroKicker = getEyebrow(page.sourcePath);
  const combinedDocumentation = page.outputFile === "index.html" ? renderCombinedDocumentation(pages) : "";
  const topbarLinks = renderTopbarLinks(page);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(page.title)} | FireDrill Docs</title>
    <style>
      :root {
        --ink: #0d0d0d;
        --paper: #f8f3ea;
        --card: #fffdf8;
        --line: #1a1a1a;
        --orange: #ff6b35;
        --blue: #4562ff;
        --yellow: #ffd44d;
        --teal: #2ec4b6;
        --violet: #7b61ff;
        --coral: #ff8a5b;
        --mint: #d9fff4;
        --sky: #dbe7ff;
        --peach: #ffe1d1;
        --muted: #5c5c5c;
      }
      * { box-sizing: border-box; }
      html { scroll-behavior: smooth; }
      body {
        margin: 0;
        color: var(--ink);
        background:
          radial-gradient(circle at top right, rgba(255, 107, 53, 0.18), transparent 28%),
          radial-gradient(circle at top left, rgba(69, 98, 255, 0.16), transparent 24%),
          radial-gradient(circle at 20% 60%, rgba(46, 196, 182, 0.12), transparent 22%),
          radial-gradient(circle at 82% 72%, rgba(123, 97, 255, 0.1), transparent 18%),
          var(--paper);
        font-family: Inter, Arial, sans-serif;
      }
      a { color: inherit; }
      .topbar {
        display: flex;
        flex-direction: column;
        gap: 1rem;
        align-items: flex-start;
        padding: 1rem 1.4rem;
        border-bottom: 2px solid var(--line);
        background:
          linear-gradient(90deg, rgba(255, 255, 255, 0.92), rgba(255, 244, 223, 0.92)),
          rgba(248, 243, 234, 0.92);
        backdrop-filter: blur(10px);
        position: sticky;
        top: 0;
        z-index: 10;
      }
      .brand {
        display: inline-flex;
        align-items: center;
        gap: 0.75rem;
        font-weight: 800;
        letter-spacing: 0.02em;
      }
      .brand-mark {
        width: 0.95rem;
        height: 0.95rem;
        background: linear-gradient(135deg, var(--orange), var(--yellow));
        border: 2px solid var(--line);
        box-shadow: 4px 4px 0 var(--line);
      }
      .topbar-links {
        display: flex;
        gap: 0.8rem;
        flex-wrap: wrap;
        width: 100%;
        justify-content: flex-end;
        padding-top: 0.15rem;
      }
      .topbar-links a {
        text-decoration: none;
        padding: 0.45rem 0.8rem;
        border: 2px solid var(--line);
        background: linear-gradient(180deg, white, #fff4e9);
        font-size: 0.95rem;
        transition: transform 120ms ease, box-shadow 120ms ease, background 120ms ease;
      }
      .topbar-links a:hover {
        transform: translateY(-2px);
        box-shadow: 5px 5px 0 rgba(13, 13, 13, 0.12);
        background: linear-gradient(180deg, #ffffff, var(--sky));
      }
      .topbar-links a.active-tab {
        background: linear-gradient(135deg, var(--orange), var(--violet));
        color: white;
      }
      .page {
        display: grid;
        grid-template-columns: minmax(0, 320px) minmax(0, 1fr);
        gap: 1.5rem;
        padding: 1.5rem;
      }
      aside {
        align-self: start;
        position: sticky;
        top: 8rem;
        border: 2px solid var(--line);
        background:
          linear-gradient(180deg, rgba(255, 238, 198, 0.85), rgba(255, 255, 255, 0.94)),
          #fff9ef;
        box-shadow: 10px 10px 0 rgba(13, 13, 13, 0.12);
      }
      .aside-inner { padding: 1.2rem; }
      .aside-kicker {
        display: inline-block;
        margin-bottom: 0.8rem;
        padding: 0.2rem 0.5rem;
        border: 2px solid var(--line);
        background: var(--yellow);
        font-size: 0.78rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }
      .aside-copy {
        color: var(--muted);
        line-height: 1.6;
        margin: 0 0 1rem;
      }
      aside ul { list-style: none; margin: 0; padding: 0; }
      aside li + li { margin-top: 0.6rem; }
      aside a {
        display: block;
        text-decoration: none;
        padding: 0.75rem 0.9rem;
        border: 2px solid transparent;
        background: rgba(255, 255, 255, 0.8);
        font-weight: 600;
      }
      aside a.active {
        border-color: var(--line);
        background: linear-gradient(135deg, var(--sky), white);
        box-shadow: 6px 6px 0 rgba(13, 13, 13, 0.12);
      }
      main { min-width: 0; }
      .hero {
        border: 2px solid var(--line);
        background:
          linear-gradient(130deg, rgba(255, 255, 255, 0.97), rgba(255, 248, 235, 0.9)),
          linear-gradient(180deg, rgba(219, 231, 255, 0.3), rgba(217, 255, 244, 0.24)),
          var(--card);
        box-shadow: 12px 12px 0 rgba(13, 13, 13, 0.14);
        padding: 2rem;
        overflow: hidden;
        position: relative;
      }
      .hero::after {
        content: "";
        position: absolute;
        right: -3rem;
        top: -3rem;
        width: 13rem;
        height: 13rem;
        border-radius: 28% 72% 40% 60%;
        background: linear-gradient(135deg, rgba(255, 107, 53, 0.3), rgba(69, 98, 255, 0.2), rgba(46, 196, 182, 0.18));
        border: 2px solid var(--line);
        transform: rotate(14deg);
      }
      .eyebrow {
        display: inline-block;
        padding: 0.25rem 0.55rem;
        border: 2px solid var(--line);
        background: var(--orange);
        color: white;
        font-size: 0.78rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.09em;
      }
      .hero h1 {
        margin: 0.9rem 0 0.7rem;
        max-width: 10ch;
        font-size: clamp(2.4rem, 6vw, 5.4rem);
        line-height: 0.92;
        letter-spacing: -0.05em;
      }
      .hero p {
        max-width: 46rem;
        margin: 0;
        font-size: 1.12rem;
        line-height: 1.75;
      }
      .hero-grid {
        display: grid;
        grid-template-columns: minmax(0, 1.35fr) minmax(280px, 0.9fr);
        gap: 1.2rem;
        align-items: end;
      }
      .hero-note {
        border: 2px solid var(--line);
        background: linear-gradient(180deg, white, var(--mint));
        padding: 1rem;
        position: relative;
        z-index: 1;
      }
      .hero-note strong {
        display: block;
        margin-bottom: 0.45rem;
        font-size: 1rem;
      }
      .hero-note span {
        color: var(--muted);
        line-height: 1.65;
      }
      .stats-row {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 0.9rem;
        margin-top: 1.2rem;
      }
      .stat-card {
        border: 2px solid var(--line);
        background: white;
        padding: 1rem;
        box-shadow: 8px 8px 0 rgba(13, 13, 13, 0.08);
      }
      .stat-card:nth-child(1) {
        background: linear-gradient(180deg, #fff8d6, white);
      }
      .stat-card:nth-child(2) {
        background: linear-gradient(180deg, #dff7ff, white);
      }
      .stat-card:nth-child(3) {
        background: linear-gradient(180deg, #f0e5ff, white);
      }
      .stat-value {
        display: block;
        margin-bottom: 0.35rem;
        font-size: 1.35rem;
        font-weight: 800;
      }
      .stat-label {
        color: var(--muted);
        line-height: 1.5;
      }
      .section-heading {
        display: flex;
        justify-content: space-between;
        align-items: end;
        gap: 1rem;
        margin-bottom: 1rem;
      }
      .section-heading h2 {
        margin: 0;
        font-size: clamp(1.4rem, 3vw, 2.3rem);
        line-height: 1;
      }
      .section-kicker {
        color: #ffd7bf;
        font-size: 0.8rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.09em;
      }
      .article-shell {
        margin-top: 1.5rem;
        border: 2px solid var(--line);
        background: linear-gradient(180deg, white, #fffdf8);
        box-shadow: 12px 12px 0 rgba(13, 13, 13, 0.1);
      }
      .combined-shell {
        margin-top: 1.5rem;
        border: 2px solid var(--line);
        background: linear-gradient(180deg, #fffdf8, #fff7ef);
        box-shadow: 12px 12px 0 rgba(13, 13, 13, 0.08);
        padding: 1.5rem;
      }
      .combined-intro {
        max-width: 52rem;
        margin: 0 0 1.25rem;
        color: var(--muted);
      }
      .combined-doc + .combined-doc {
        margin-top: 1.25rem;
      }
      .combined-doc {
        border: 2px solid var(--line);
        background: white;
      }
      .combined-header {
        display: flex;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
        align-items: center;
        padding: 0.9rem 1.1rem;
        border-bottom: 2px solid var(--line);
        background: linear-gradient(90deg, #f3efe7, #fff7cc);
      }
      .combined-doc:nth-child(2n) .combined-header {
        background: linear-gradient(90deg, #e3f3ff, #eef7ff);
      }
      .combined-doc:nth-child(3n) .combined-header {
        background: linear-gradient(90deg, #ffe6da, #fff0e7);
      }
      .combined-body {
        padding: 1.3rem;
      }
      .combined-body h1 {
        font-size: clamp(1.7rem, 3vw, 2.5rem);
      }
      .combined-body h2:first-child,
      .combined-body h1:first-child {
        margin-top: 0;
      }
      .article-toolbar {
        display: flex;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
        align-items: center;
        padding: 0.9rem 1.2rem;
        border-bottom: 2px solid var(--line);
        background: linear-gradient(90deg, #fff3d8, #ffe1d1);
      }
      .toolbar-chip {
        display: inline-block;
        padding: 0.3rem 0.6rem;
        border: 2px solid var(--line);
        background: linear-gradient(135deg, white, #fff9ec);
        font-size: 0.82rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }
      article {
        padding: 2rem;
      }
      article h1 {
        margin: 0 0 1rem;
        font-size: clamp(2rem, 4vw, 3.6rem);
        line-height: 0.98;
        letter-spacing: -0.04em;
      }
      article h2 {
        margin-top: 2.4rem;
        margin-bottom: 0.9rem;
        padding-top: 1rem;
        border-top: 2px solid var(--line);
        font-size: clamp(1.3rem, 3vw, 2rem);
        line-height: 1.1;
      }
      article h3 {
        margin-top: 1.7rem;
        margin-bottom: 0.6rem;
        font-size: 1.1rem;
      }
      article p, article li, blockquote {
        font-size: 1.02rem;
        line-height: 1.8;
      }
      article ul, article ol {
        padding-left: 1.35rem;
      }
      article li + li {
        margin-top: 0.35rem;
      }
      article code {
        background: #fff2c2;
        padding: 0.14rem 0.34rem;
        border: 1px solid rgba(13, 13, 13, 0.22);
        border-radius: 4px;
      }
      article pre {
        margin: 1.2rem 0;
        padding: 1rem 1.1rem;
        overflow-x: auto;
        border: 2px solid var(--line);
        background: #101010;
        color: #f6f2ea;
        box-shadow: 8px 8px 0 rgba(13, 13, 13, 0.08);
      }
      article pre code {
        background: transparent;
        border: 0;
        padding: 0;
        color: inherit;
      }
      article blockquote {
        margin: 1.3rem 0;
        padding: 1rem 1rem 1rem 1.2rem;
        border-left: 6px solid var(--orange);
        background: linear-gradient(90deg, #fff6ed, #fffdf7);
      }
      article .table-wrap {
        margin: 1.3rem 0;
        overflow-x: auto;
      }
      article table {
        width: 100%;
        border-collapse: collapse;
        border: 2px solid var(--line);
        background: white;
      }
      article th,
      article td {
        padding: 0.85rem 0.9rem;
        border: 2px solid var(--line);
        text-align: left;
        vertical-align: top;
      }
      article th {
        background: linear-gradient(180deg, #fff3d8, #ffe8bd);
        font-size: 0.94rem;
      }
      article a {
        color: var(--blue);
        text-underline-offset: 0.16em;
      }
      article img {
        display: block;
        max-width: 100%;
        height: auto;
        margin: 1.2rem 0;
        border: 2px solid var(--line);
        box-shadow: 8px 8px 0 rgba(13, 13, 13, 0.08);
        background: white;
      }
      .toolbar-note {
        color: var(--muted);
        font-weight: 700;
      }
      .source-link {
        text-decoration: none;
        font-weight: 700;
      }
      @media (max-width: 1080px) {
        .page {
          grid-template-columns: 1fr;
        }
        aside {
          position: static;
        }
      }
      @media (max-width: 780px) {
        .hero-grid,
        .stats-row {
          grid-template-columns: 1fr;
        }
        .topbar {
          padding: 0.95rem 1rem;
        }
        .hero {
          padding: 1.4rem;
        }
        article {
          padding: 1.3rem;
        }
      }
    </style>
  </head>
  <body>
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true"></span>
        <span>FireDrill Docs</span>
      </div>
      <div class="topbar-links">
${topbarLinks}
      </div>
    </header>
    <div class="page">
      <aside>
        <div class="aside-inner">
          <span class="aside-kicker">Navigation</span>
          <p class="aside-copy">Open-source documentation for the FireDrill verification project, verification flow, and WebMCP readiness.</p>
          <ul>
${navigation}
          </ul>
        </div>
      </aside>
      <main>
        <section class="hero">
          <div class="hero-grid">
            <div>
              <span class="eyebrow">${escapeHtml(heroKicker)}</span>
              <h1>${escapeHtml(page.title)}</h1>
              <p>${escapeHtml(page.lead)}</p>
            </div>
            <div class="hero-note">
              <strong>Why it matters</strong>
              <span>These docs are written for both decision-makers and implementers. They explain the public-interest case for safer agent interactions and the concrete system used to verify them.</span>
            </div>
          </div>
          <div class="stats-row">
            ${renderQuickFacts(page.sourcePath)}
          </div>
        </section>
        <section class="article-shell">
          <div class="article-toolbar">
            <span class="toolbar-chip">${escapeHtml(heroKicker)}</span>
            <span class="toolbar-note">Shareable HTML brief</span>
          </div>
          <article>
${page.bodyHtml}
          </article>
        </section>
        ${combinedDocumentation}
      </main>
    </div>
  </body>
</html>`;
}

async function collectDocs() {
  const availableSources = new Set();
  availableSources.add("README.md");

  for (const file of await readdir(docsRoot)) {
    if (file.endsWith(".md")) {
      availableSources.add(`docs/${file}`);
    }
  }

  return orderedSources.filter((sourcePath) => availableSources.has(sourcePath));
}

async function copyImages() {
  const source = path.join(docsRoot, "images");
  const destination = path.join(outputRoot, "images");
  let entries;
  try {
    entries = await readdir(source);
  } catch {
    return;
  }
  await mkdir(destination, { recursive: true });
  for (const entry of entries) {
    await copyFile(path.join(source, entry), path.join(destination, entry));
  }
}

async function copyExamples() {
  const source = path.join(repoRoot, "examples");
  const destination = path.join(outputRoot, "examples");
  let entries;
  try {
    entries = await readdir(source);
  } catch {
    return;
  }
  await mkdir(destination, { recursive: true });
  for (const entry of entries) {
    await copyFile(path.join(source, entry), path.join(destination, entry));
  }
}

async function copyPolicyPacks() {
  const source = path.join(repoRoot, "policy-packs");
  const destination = path.join(outputRoot, "policy-packs");
  let entries;
  try {
    entries = await readdir(source);
  } catch {
    return;
  }
  await mkdir(destination, { recursive: true });
  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }
    await copyFile(path.join(source, entry), path.join(destination, entry));
  }
}

async function build() {
  await mkdir(outputRoot, { recursive: true });
  await rm(path.join(outputRoot, "markdown"), { recursive: true, force: true });
  await rm(path.join(outputRoot, "images"), { recursive: true, force: true });
  await rm(path.join(outputRoot, "examples"), { recursive: true, force: true });
  await rm(path.join(outputRoot, "policy-packs"), { recursive: true, force: true });
  await copyImages();
  await copyExamples();
  await copyPolicyPacks();

  const sources = await collectDocs();
  const pages = [];

  for (const sourcePath of sources) {
    const absoluteSource = path.join(repoRoot, sourcePath);
    const markdown = await readFile(absoluteSource, "utf8");
    const outputFile = slugify(sourcePath);
    const title = extractTitle(markdown, path.basename(sourcePath, ".md"));
    const lead = extractLead(markdown);
    const bodyHtml = renderMarkdown(markdown);
    pages.push({ sourcePath, outputFile, title, lead, markdown, bodyHtml });
  }

  const expectedOutputs = new Set(pages.map((page) => page.outputFile));
  for (const existingEntry of await readdir(outputRoot)) {
    if (existingEntry.endsWith(".html") && !expectedOutputs.has(existingEntry)) {
      await rm(path.join(outputRoot, existingEntry), { force: true });
    }
  }

  for (const page of pages) {
    const html = renderPage({ page, pages });
    await writeFile(path.join(outputRoot, page.outputFile), html, "utf8");
  }
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
