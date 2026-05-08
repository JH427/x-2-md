/**
 * Shared helpers for popup/background logic.
 * Keep these functions dependency-free so the extension stays no-build.
 */

export function normalizeWhitespace(input) {
  return String(input || "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function cleanText(input) {
  return normalizeWhitespace(String(input || "").replace(/\s+/g, " "));
}

export function escapeYamlValue(input) {
  const value = String(input || "").replace(/"/g, '\\"');
  return `"${value}"`;
}

export function slugifyFilename(input, fallback = "x-article") {
  const cleaned = cleanText(input)
    .toLowerCase()
    .replace(/['’"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return (cleaned || fallback).slice(0, 100);
}

export function ensureMdExtension(filename) {
  return filename.endsWith(".md") ? filename : `${filename}.md`;
}

function renderBlock(block) {
  if (!block) return "";

  if (block.type === "heading") {
    const level = Math.min(Math.max(Number(block.level) || 1, 1), 6);
    return `${"#".repeat(level)} ${block.text || ""}`.trim();
  }

  if (block.type === "paragraph") {
    return block.text || "";
  }

  if (block.type === "blockquote") {
    const text = (block.text || "")
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    return text;
  }

  if (block.type === "list") {
    const items = Array.isArray(block.items) ? block.items : [];
    return items
      .map((item, idx) =>
        block.ordered ? `${idx + 1}. ${item || ""}` : `- ${item || ""}`
      )
      .join("\n");
  }

  return block.text || "";
}

export function blocksToMarkdown(blocks) {
  const rendered = (Array.isArray(blocks) ? blocks : [])
    .map(renderBlock)
    .map((v) => normalizeWhitespace(v))
    .filter(Boolean);
  return rendered.join("\n\n").trim();
}

export function buildFrontmatter(metadata) {
  const title = cleanText(metadata?.title || "Untitled");
  const author = cleanText(metadata?.author || "Unknown");
  const published = cleanText(metadata?.published || "");
  const source = cleanText(metadata?.source || "");
  return [
    "---",
    `title: ${escapeYamlValue(title)}`,
    `author: ${escapeYamlValue(author)}`,
    `published: ${escapeYamlValue(published)}`,
    `source: ${escapeYamlValue(source)}`,
    "---"
  ].join("\n");
}

export function buildMarkdownDocument(extraction) {
  const title = cleanText(extraction?.title || "Untitled");
  const author = cleanText(extraction?.author || "Unknown");
  const published = cleanText(extraction?.published || "");
  const source = cleanText(extraction?.source || extraction?.url || "");
  const bodyMarkdown = blocksToMarkdown(extraction?.blocks || []);
  const frontmatter = buildFrontmatter({ title, author, published, source });
  return `${frontmatter}\n\n# ${title}\n\n${bodyMarkdown}`.trim() + "\n";
}

