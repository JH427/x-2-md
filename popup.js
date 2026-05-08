import { buildMarkdownDocument, ensureMdExtension, slugifyFilename } from "./utils.js";

const button = document.getElementById("downloadBtn");
const statusEl = document.getElementById("status");

function setStatus(message, type = "") {
  statusEl.textContent = message;
  statusEl.className = `status ${type}`.trim();
}

function summarizeBlocks(blocks) {
  const list = Array.isArray(blocks) ? blocks : [];
  const counts = list.reduce(
    (acc, block) => {
      const type = String(block?.type || "");
      if (type === "heading") acc.heading += 1;
      else if (type === "paragraph") acc.paragraph += 1;
      else if (type === "list") acc.list += 1;
      else if (type === "blockquote") acc.blockquote += 1;
      return acc;
    },
    { heading: 0, paragraph: 0, list: 0, blockquote: 0 }
  );
  return `h:${counts.heading} p:${counts.paragraph} l:${counts.list} q:${counts.blockquote}`;
}

function isSupportedHost(urlString) {
  try {
    const url = new URL(urlString);
    const host = url.hostname.toLowerCase();
    return (
      host === "x.com" ||
      host.endsWith(".x.com") ||
      host === "twitter.com" ||
      host.endsWith(".twitter.com")
    );
  } catch {
    return false;
  }
}

function isLikelyArticleUrl(urlString) {
  try {
    const url = new URL(urlString);
    const path = url.pathname;
    return (
      /\/i\/articles\//i.test(path) ||
      /\/articles\//i.test(path) ||
      /^\/[^/]+\/status\/\d+/i.test(path) ||
      /^\/i\/status\/\d+/i.test(path)
    );
  } catch {
    return false;
  }
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

async function runExtraction(tabId) {
  // First inject the runtime extractor file.
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"]
  });

  // Then call the extractor function in page context and return its structured payload.
  const [result] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => window.__X2MD_extractArticle()
  });

  return result?.result;
}

async function downloadMarkdown(markdown, filename) {
  return chrome.runtime.sendMessage({
    type: "DOWNLOAD_MARKDOWN",
    payload: { markdown, filename }
  });
}

async function onDownloadClick() {
  button.disabled = true;
  setStatus("Checking current tab...");

  try {
    const tab = await getActiveTab();
    if (!tab?.id || !tab.url) {
      throw new Error("No active tab found.");
    }

    if (!isSupportedHost(tab.url)) {
      throw new Error("Open an article on x.com or twitter.com, then try again.");
    }

    if (!isLikelyArticleUrl(tab.url)) {
      throw new Error(
        "This URL is not a supported X article/post page. Open /i/articles/... or /<user>/status/<id>."
      );
    }

    setStatus("Extracting article content from page...");
    const extractionResult = await runExtraction(tab.id);
    if (!extractionResult?.ok) {
      throw new Error(extractionResult?.error || "Failed to extract article content.");
    }

    const extraction = extractionResult.data;
    setStatus("Converting content to Markdown...");
    const markdown = buildMarkdownDocument(extraction);
    const filename = ensureMdExtension(slugifyFilename(extraction.title || "x-article"));

    setStatus("Saving to Downloads...");
    const response = await downloadMarkdown(markdown, filename);
    if (!response?.ok) {
      throw new Error(response?.error || "Download failed.");
    }

    const blockSummary = summarizeBlocks(extraction.blocks);
    const layer = extraction.extractionLayer || "unknown";
    setStatus(`Saved: ${response.filename} (${layer}, ${blockSummary})`, "success");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error || "Unknown error"), "error");
  } finally {
    button.disabled = false;
  }
}

button.addEventListener("click", onDownloadClick);
setStatus("Ready.");
