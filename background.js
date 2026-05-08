/**
 * Background service worker:
 * receives markdown payloads from popup and saves them to Downloads.
 */

function markdownToDataUrl(markdown) {
  const utf8Bytes = new TextEncoder().encode(markdown);
  let binary = "";
  for (let i = 0; i < utf8Bytes.length; i += 1) {
    binary += String.fromCharCode(utf8Bytes[i]);
  }
  return `data:text/markdown;charset=utf-8;base64,${btoa(binary)}`;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "DOWNLOAD_MARKDOWN") {
    return;
  }

  (async () => {
    try {
      const markdown = String(message?.payload?.markdown || "").trim();
      const filename = String(message?.payload?.filename || "x-article.md");

      if (!markdown) {
        throw new Error("No markdown content was provided for download.");
      }

      const url = markdownToDataUrl(markdown);
      const downloadId = await chrome.downloads.download({
        url,
        filename,
        saveAs: false,
        conflictAction: "uniquify"
      });

      if (typeof downloadId !== "number") {
        throw new Error("Chrome did not return a download id.");
      }

      sendResponse({ ok: true, filename });
    } catch (error) {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error || "Download failed")
      });
    }
  })();

  return true;
});

