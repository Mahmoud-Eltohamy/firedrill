import { mkdir, readFile, readdir, rm, writeFile, copyFile } from "node:fs/promises";
import path from "node:path";

const repoRoot = process.cwd();
const docsRoot = path.join(repoRoot, "docs");
const outputRoot = path.join(repoRoot, "public");
const markdownOutputRoot = path.join(outputRoot, "markdown");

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
  if (href === "README.md") {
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

  for (const line of lines) {
    if (line.startsWith("```")) {
      flushParagraph();
      closeList();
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
  if (inCodeBlock) {
    flushCodeBlock();
  }

  return html.join("\n");
}

function extractTitle(markdown, fallbackTitle) {
  const match = markdown.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : fallbackTitle;
}

function renderPage({ title, navItems, bodyHtml, sourcePath }) {
  const navigation = navItems
    .map((item) => `<li><a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a></li>`)
    .join("\n");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} | Fire Drill Docs</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 0; color: #172033; background: #f5f7fb; }
      .layout { display: grid; grid-template-columns: 280px minmax(0, 1fr); min-height: 100vh; }
      nav { background: #111827; color: #f8fafc; padding: 1.5rem; }
      nav h1 { font-size: 1.05rem; margin: 0 0 0.5rem; }
      nav p { margin: 0 0 1rem; color: #cbd5e1; line-height: 1.5; }
      nav ul { list-style: none; margin: 0; padding: 0; }
      nav li + li { margin-top: 0.6rem; }
      nav a { color: #e0e7ff; text-decoration: none; }
      main { max-width: 900px; padding: 2rem 2.5rem; }
      article { background: white; border: 1px solid #dbe2ea; border-radius: 16px; padding: 2rem; box-shadow: 0 8px 20px rgba(18, 28, 45, 0.06); }
      h1, h2, h3 { color: #0f172a; }
      p, li { line-height: 1.65; }
      code { background: #eef2ff; padding: 0.1rem 0.3rem; border-radius: 4px; }
      pre { background: #0f172a; color: #e2e8f0; padding: 1rem; border-radius: 12px; overflow-x: auto; }
      pre code { background: transparent; padding: 0; }
      a { color: #2151d1; }
      .meta { margin-top: 1.5rem; font-size: 0.95rem; color: #475569; }
      @media (max-width: 900px) {
        .layout { grid-template-columns: 1fr; }
      }
    </style>
  </head>
  <body>
    <div class="layout">
      <nav>
        <h1>Fire Drill Docs</h1>
        <p>Repository docs built from Markdown for local use and GitLab Pages.</p>
        <ul>
${navigation}
        </ul>
      </nav>
      <main>
        <article>
${bodyHtml}
          <p class="meta">Source Markdown: <a href="markdown/${escapeHtml(path.basename(sourcePath))}">${escapeHtml(path.basename(sourcePath))}</a></p>
        </article>
      </main>
    </div>
  </body>
</html>`;
}

async function collectDocs() {
  const docFiles = (await readdir(docsRoot))
    .filter((file) => file.endsWith(".md"))
    .sort((left, right) => left.localeCompare(right))
    .map((file) => path.join("docs", file));

  return ["README.md", ...docFiles];
}

async function build() {
  await rm(outputRoot, { recursive: true, force: true });
  await mkdir(markdownOutputRoot, { recursive: true });

  const sources = await collectDocs();
  const pages = [];

  for (const sourcePath of sources) {
    const absoluteSource = path.join(repoRoot, sourcePath);
    const markdown = await readFile(absoluteSource, "utf8");
    const outputFile = slugify(sourcePath);
    const title = extractTitle(markdown, path.basename(sourcePath, ".md"));
    pages.push({ sourcePath, outputFile, title, markdown });
    await copyFile(absoluteSource, path.join(markdownOutputRoot, path.basename(sourcePath)));
  }

  const navItems = pages.map((page) => ({ href: page.outputFile, label: page.title }));

  for (const page of pages) {
    const html = renderPage({
      title: page.title,
      navItems,
      bodyHtml: renderMarkdown(page.markdown),
      sourcePath: page.sourcePath,
    });
    await writeFile(path.join(outputRoot, page.outputFile), html, "utf8");
  }
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
