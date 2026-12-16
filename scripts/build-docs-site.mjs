import { mkdir, readFile, readdir, rm, writeFile, copyFile } from "node:fs/promises";
import path from "node:path";

const repoRoot = process.cwd();
const docsRoot = path.join(repoRoot, "docs");
const outputRoot = path.join(repoRoot, "public");
const markdownOutputRoot = path.join(outputRoot, "markdown");
const orderedSources = [
  "docs/index.md",
  "docs/mission-vision.md",
  "docs/ai-safety-and-fairness.md",
  "README.md",
  "docs/repository-architecture.md",
  "docs/demo-modes.md",
  "docs/headed-e2e.md",
  "docs/webmcp-readiness.md",
  "docs/github-pages.md",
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
  if (href === "README.md" || href === "../README.md") {
    return "readme.html";
  }
  if (href.endsWith(".md")) {
    return `${path.basename(href, ".md")}.html`;
  }
  return href;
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

  for (const line of lines) {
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
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("- ") || /^\d+\./.test(trimmed) || trimmed.startsWith("```")) {
      continue;
    }
    return trimmed;
  }
  return "Documentation for the Fire Drill open-source verification project, Firefox workflow, and browser tooling.";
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
  if (sourcePath.includes("architecture")) {
    return "System Design";
  }
  if (sourcePath.includes("demo-modes")) {
    return "Demo Coverage";
  }
  if (sourcePath.includes("headed-e2e")) {
    return "Browser Verification";
  }
  if (sourcePath.includes("github-pages")) {
    return "Publishing";
  }
  if (sourcePath.includes("webmcp")) {
    return "WebMCP";
  }
  return "Fire Drill Docs";
}

function renderQuickFacts(sourcePath) {
  const facts = [
    { label: "Safe + Failing demos", value: "2" },
    { label: "Report formats", value: "3" },
    { label: "Verifier surfaces", value: "CLI + HTTP + WebMCP" },
  ];

  if (sourcePath === "README.md") {
    facts.unshift({ label: "Core split", value: "Framework + Demo" });
  }

  return facts
    .slice(0, 3)
    .map(
      (fact) => `<div class="stat-card"><span class="stat-value">${escapeHtml(fact.value)}</span><span class="stat-label">${escapeHtml(fact.label)}</span></div>`,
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
    <p class="combined-intro">This page consolidates the mission, vision, open-source project scope, technical architecture, safe and failing demos, Firefox workflow, and WebMCP readiness notes into one shareable document.</p>
    ${sections}
  </section>`;
}

function renderTopbarLinks(currentPage) {
  const links = [
    { label: "Overview", href: "index.html" },
    { label: "Mission", href: "mission-vision.html" },
    { label: "Safety", href: "ai-safety-and-fairness.html" },
    { label: "Architecture", href: "repository-architecture.html" },
    { label: "Demo Flow", href: "demo-modes.html" },
    { label: "WebMCP", href: "webmcp-readiness.html" },
  ];

  return links
    .map((link) => {
      const activeClass = currentPage.outputFile === link.href ? " class=\"active-tab\"" : "";
      return `<a${activeClass} href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`;
    })
    .join("\n");
}

function renderSpotlightCards(currentPage, pages) {
  const spotlightPages = pages
    .filter((page) => page.outputFile !== currentPage.outputFile)
    .slice(0, 4)
    .map(
      (page) => `<a class="spotlight-card" href="${escapeHtml(page.outputFile)}">
        <span class="spotlight-label">${escapeHtml(getEyebrow(page.sourcePath))}</span>
        <strong>${escapeHtml(page.title)}</strong>
        <span>${escapeHtml(page.lead)}</span>
      </a>`,
    )
    .join("");

  return `<section class="spotlight-section">
    <div class="section-heading">
      <span class="section-kicker">Explore</span>
      <h2>Key docs at a glance</h2>
    </div>
    <div class="spotlight-grid">${spotlightPages}</div>
  </section>`;
}

function renderPage({ page, pages }) {
  const navigation = pages
    .map((item) => {
      const activeClass = item.outputFile === page.outputFile ? " class=\"active\"" : "";
      return `<li><a${activeClass} href="${escapeHtml(item.outputFile)}">${escapeHtml(item.title)}</a></li>`;
    })
    .join("\n");

  const heroKicker = getEyebrow(page.sourcePath);
  const spotlight = renderSpotlightCards(page, pages);
  const combinedDocumentation = page.outputFile === "index.html" ? renderCombinedDocumentation(pages) : "";
  const topbarLinks = renderTopbarLinks(page);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(page.title)} | Fire Drill Docs</title>
    <style>
      :root {
        --ink: #0d0d0d;
        --paper: #f8f3ea;
        --card: #fffdf8;
        --line: #1a1a1a;
        --orange: #ff6b35;
        --blue: #4562ff;
        --yellow: #ffd44d;
        --muted: #5c5c5c;
      }
      * { box-sizing: border-box; }
      html { scroll-behavior: smooth; }
      body {
        margin: 0;
        color: var(--ink);
        background:
          radial-gradient(circle at top right, rgba(255, 107, 53, 0.16), transparent 28%),
          radial-gradient(circle at top left, rgba(69, 98, 255, 0.14), transparent 24%),
          var(--paper);
        font-family: Inter, Arial, sans-serif;
      }
      a { color: inherit; }
      .topbar {
        display: flex;
        justify-content: space-between;
        gap: 1rem;
        align-items: center;
        padding: 1rem 1.4rem;
        border-bottom: 2px solid var(--line);
        background: rgba(248, 243, 234, 0.92);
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
      }
      .topbar-links a {
        text-decoration: none;
        padding: 0.45rem 0.8rem;
        border: 2px solid var(--line);
        background: white;
        font-size: 0.95rem;
      }
      .topbar-links a.active-tab {
        background: var(--orange);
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
        top: 5.2rem;
        border: 2px solid var(--line);
        background: #fff9ef;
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
        background: rgba(255, 255, 255, 0.72);
        font-weight: 600;
      }
      aside a.active {
        border-color: var(--line);
        background: white;
        box-shadow: 6px 6px 0 rgba(13, 13, 13, 0.12);
      }
      main { min-width: 0; }
      .hero {
        border: 2px solid var(--line);
        background:
          linear-gradient(130deg, rgba(255, 255, 255, 0.96), rgba(255, 248, 235, 0.94)),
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
        background: linear-gradient(135deg, rgba(255, 107, 53, 0.24), rgba(69, 98, 255, 0.16));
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
        background: white;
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
      .spotlight-section {
        margin-top: 1.5rem;
        border: 2px solid var(--line);
        background: #0d0d0d;
        color: white;
        padding: 1.5rem;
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
      .spotlight-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 1rem;
      }
      .spotlight-card {
        display: block;
        text-decoration: none;
        border: 2px solid white;
        background: rgba(255, 255, 255, 0.06);
        padding: 1rem;
      }
      .spotlight-card strong {
        display: block;
        margin: 0.2rem 0 0.45rem;
        font-size: 1.05rem;
      }
      .spotlight-card span {
        display: block;
        color: rgba(255, 255, 255, 0.82);
        line-height: 1.6;
      }
      .spotlight-label {
        color: #ffb08c;
        font-size: 0.78rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }
      .article-shell {
        margin-top: 1.5rem;
        border: 2px solid var(--line);
        background: white;
        box-shadow: 12px 12px 0 rgba(13, 13, 13, 0.1);
      }
      .combined-shell {
        margin-top: 1.5rem;
        border: 2px solid var(--line);
        background: #fffdf8;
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
        background: #f3efe7;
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
        background: #fff3d8;
      }
      .toolbar-chip {
        display: inline-block;
        padding: 0.3rem 0.6rem;
        border: 2px solid var(--line);
        background: white;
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
        background: #fff6ed;
      }
      article a {
        color: var(--blue);
        text-underline-offset: 0.16em;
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
        .stats-row,
        .spotlight-grid {
          grid-template-columns: 1fr;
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
        <span>Fire Drill Docs</span>
      </div>
      <div class="topbar-links">
${topbarLinks}
        <a href="markdown/${escapeHtml(path.basename(page.sourcePath))}">Source Markdown</a>
      </div>
    </header>
    <div class="page">
      <aside>
        <div class="aside-inner">
          <span class="aside-kicker">Navigation</span>
          <p class="aside-copy">Open-source documentation for the Fire Drill verification project, Firefox workflow, WebMCP readiness, and publishing workflow.</p>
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
              <span>Fire Drill is both a public-interest demo and a verification system. These docs explain the safe and failure experiences, the browser workflow, and how contributors can evaluate agent readiness on the open web.</span>
            </div>
          </div>
          <div class="stats-row">
            ${renderQuickFacts(page.sourcePath)}
          </div>
        </section>
        ${spotlight}
        <section class="article-shell">
          <div class="article-toolbar">
            <span class="toolbar-chip">${escapeHtml(heroKicker)}</span>
            <a class="source-link" href="markdown/${escapeHtml(path.basename(page.sourcePath))}">Open source Markdown</a>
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

async function build() {
  await mkdir(outputRoot, { recursive: true });
  await mkdir(markdownOutputRoot, { recursive: true });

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
    await copyFile(absoluteSource, path.join(markdownOutputRoot, path.basename(sourcePath)));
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
