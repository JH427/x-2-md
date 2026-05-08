/**
 * Runtime-injected extractor for X/Twitter pages.
 *
 * Layered strategy:
 * 1) Semantic containers (article/main)
 * 2) X-specific selectors
 * 3) Visible text block harvesting fallback
 *
 * The function is attached to window so popup.js can invoke it
 * via chrome.scripting.executeScript after this file is injected.
 */
(function attachExtractor() {
  function cleanText(input) {
    return String(input || "")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function isVisible(el) {
    if (!el || !(el instanceof Element)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  async function waitForAnySelector(selectors, timeoutMs = 5000) {
    const findNow = () => selectors.map((s) => document.querySelector(s)).find(Boolean) || null;
    const immediate = findNow();
    if (immediate) return immediate;

    return new Promise((resolve) => {
      let done = false;
      const finish = (node) => {
        if (done) return;
        done = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve(node || null);
      };

      const observer = new MutationObserver(() => {
        const found = findNow();
        if (found) finish(found);
      });

      observer.observe(document.documentElement || document.body, {
        childList: true,
        subtree: true
      });

      const timer = setTimeout(() => finish(null), timeoutMs);
    });
  }

  function uniqueByKey(items, keyFn) {
    const out = [];
    const seen = new Set();
    for (const item of items) {
      const key = keyFn(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  }

  function isLikelyJunk(el) {
    if (!el) return true;
    if (el.closest("nav, aside, header, footer")) return true;
    if (el.closest("[role='navigation'], [aria-label*='timeline' i]")) return true;
    if (el.closest("[data-testid='placementTracking']")) return true;
    const text = cleanText(el.textContent || "").toLowerCase();
    if (!text) return true;
    const junkSignals = [
      "sign up",
      "log in",
      "who to follow",
      "trending",
      "related"
    ];
    return junkSignals.some((sig) => text.includes(sig));
  }

  function extractInlineMarkdown(node) {
    if (!node) return "";

    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || "";
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return "";
    }

    const el = /** @type {Element} */ (node);
    const tag = el.tagName.toLowerCase();

    if (tag === "br") return "\n";

    if (tag === "a") {
      const href = el.getAttribute("href") || "";
      const text = cleanText(el.textContent || "");
      if (!text) return "";
      if (!href) return text;
      const absolute = href.startsWith("http")
        ? href
        : new URL(href, location.origin).toString();
      return `[${text}](${absolute})`;
    }

    if (tag === "strong" || tag === "b") {
      const text = cleanText(Array.from(el.childNodes).map(extractInlineMarkdown).join(""));
      return text ? `**${text}**` : "";
    }

    if (tag === "em" || tag === "i") {
      const text = cleanText(Array.from(el.childNodes).map(extractInlineMarkdown).join(""));
      return text ? `*${text}*` : "";
    }

    if (tag === "code") {
      const text = cleanText(el.textContent || "");
      return text ? `\`${text}\`` : "";
    }

    return Array.from(el.childNodes).map(extractInlineMarkdown).join("");
  }

  function toBlockFromElement(el) {
    const tag = el.tagName.toLowerCase();
    if (!isVisible(el) || isLikelyJunk(el)) return null;

    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag.slice(1));
      const text = cleanText(extractInlineMarkdown(el));
      return text ? { type: "heading", level, text } : null;
    }

    if (tag === "p") {
      const text = cleanText(extractInlineMarkdown(el));
      return text ? { type: "paragraph", text } : null;
    }

    if (tag === "blockquote") {
      const text = cleanText(extractInlineMarkdown(el));
      return text ? { type: "blockquote", text } : null;
    }

    if (tag === "ul" || tag === "ol") {
      const items = Array.from(el.querySelectorAll(":scope > li"))
        .map((li) => cleanText(extractInlineMarkdown(li)))
        .filter(Boolean);
      if (!items.length) return null;
      return { type: "list", ordered: tag === "ol", items };
    }

    return null;
  }

  function collectBlocksFromTwitterArticleRichText() {
    const richRoot =
      document.querySelector("[data-testid='twitterArticleRichTextView']") ||
      document.querySelector("[data-testid='longformRichTextComponent']");
    if (!richRoot) return [];

    // X longform articles are commonly DraftJS trees where each logical row is marked with data-block="true".
    const blockNodes = richRoot.querySelectorAll("[data-block='true']");
    const blocks = [];

    function extractDraftBlockText(node) {
      const textSpans = node.querySelectorAll("[data-text='true']");
      if (!textSpans.length) {
        return cleanText(extractInlineMarkdown(node));
      }
      const text = Array.from(textSpans)
        .map((span) => span.textContent || "")
        .join("");
      return cleanText(text);
    }

    for (const node of blockNodes) {
      if (!(node instanceof Element)) continue;

      const heading = node.matches("h1,h2,h3,h4,h5,h6,.longform-header-one,.longform-header-two,.longform-header-three")
        ? node
        : node.querySelector("h1,h2,h3,h4,h5,h6");

      if (heading) {
        let level = 2;
        const tag = heading.tagName.toLowerCase();
        if (/^h[1-6]$/.test(tag)) {
          level = Number(tag.slice(1)) || 2;
        } else if (heading.classList.contains("longform-header-one")) {
          level = 1;
        } else if (heading.classList.contains("longform-header-three")) {
          level = 3;
        }
        const text = extractDraftBlockText(heading);
        if (text) {
          blocks.push({ type: "heading", level, text });
          continue;
        }
      }

      const listRoot = node.matches("ul,ol") ? node : node.querySelector("ul,ol");
      if (listRoot) {
        const items = Array.from(listRoot.querySelectorAll(":scope > li"))
          .map((li) => cleanText(extractInlineMarkdown(li)))
          .filter(Boolean);
        if (items.length) {
          blocks.push({
            type: "list",
            ordered: listRoot.tagName.toLowerCase() === "ol",
            items
          });
          continue;
        }
      }

      const quote = node.matches("blockquote") ? node : node.querySelector("blockquote");
      if (quote) {
        const text = cleanText(extractInlineMarkdown(quote));
        if (text) {
          blocks.push({ type: "blockquote", text });
          continue;
        }
      }

      // Fallback for DraftJS "unstyled" blocks where the text lives under nested spans.
      const text = extractDraftBlockText(node);
      if (text) {
        blocks.push({ type: "paragraph", text });
      }
    }

    return uniqueByKey(blocks, (block) =>
      cleanText(
        block.type === "list"
          ? `${block.type}:${(block.items || []).join("|")}`
          : `${block.type}:${block.text || ""}`
      ).toLowerCase()
    );
  }

  function collectBlocksFromRoot(root) {
    if (!root) return [];
    const candidates = root.querySelectorAll("h1,h2,h3,h4,h5,h6,p,blockquote,ul,ol");
    let blocks = Array.from(candidates)
      .map(toBlockFromElement)
      .filter(Boolean);

    // X posts often render body text in non-semantic containers (e.g. div[data-testid='tweetText'] with spans).
    // If semantic blocks are sparse, harvest these containers as paragraph fallbacks.
    if (blocks.length < 2) {
      const textContainers = root.querySelectorAll("div[data-testid='tweetText'], article [lang]");
      const extraParagraphs = Array.from(textContainers)
        .filter((el) => !isLikelyJunk(el))
        .map((el) => ({
          type: "paragraph",
          text: cleanText(extractInlineMarkdown(el))
        }))
        .filter((block) => block.text);
      blocks = blocks.concat(extraParagraphs);
    }

    return uniqueByKey(blocks, (block) =>
      cleanText(
        block.type === "list"
          ? `${block.type}:${(block.items || []).join("|")}`
          : `${block.type}:${block.text || ""}`
      ).toLowerCase()
    );
  }

  function pickBestRoot(roots) {
    const scored = roots
      .filter((root) => root && isVisible(root))
      .map((root) => {
        const textLength = cleanText(root.innerText || "").length;
        const paragraphCount = root.querySelectorAll("p").length;
        const headingCount = root.querySelectorAll("h1,h2,h3").length;
        const score = textLength + paragraphCount * 100 + headingCount * 60;
        return { root, score };
      })
      .sort((a, b) => b.score - a.score);
    return scored[0]?.root || null;
  }

  function semanticContainerCandidates() {
    return Array.from(
      document.querySelectorAll("article, main article, main, [role='main'] article")
    );
  }

  function xSpecificCandidates() {
    return Array.from(
      document.querySelectorAll(
        [
          "[data-testid='article']",
          "[data-testid='tweet']",
          "[data-testid='primaryColumn'] article",
          "div[data-testid='tweetText']"
        ].join(",")
      )
    );
  }

  function fallbackVisibleRoot() {
    const main = document.querySelector("[role='main'], main");
    if (main && isVisible(main)) return main;
    const wideContainers = Array.from(document.querySelectorAll("div"))
      .filter((el) => isVisible(el))
      .map((el) => ({
        el,
        len: cleanText(el.innerText || "").length
      }))
      .sort((a, b) => b.len - a.len);
    return wideContainers[0]?.el || document.body;
  }

  function extractTitle() {
    const metaTitle =
      document.querySelector("meta[property='og:title']")?.getAttribute("content") ||
      document.querySelector("meta[name='twitter:title']")?.getAttribute("content");
    const h1 = document.querySelector("h1")?.textContent;
    const docTitle = document.title;
    const candidate = metaTitle || h1 || docTitle || "Untitled";
    return cleanText(candidate.replace(/\s+[|\-]\s+X$/i, "").replace(/\s+[|\-]\s+Twitter$/i, ""));
  }

  function extractAuthor() {
    const metaAuthor = document.querySelector("meta[name='author']")?.getAttribute("content");
    if (metaAuthor) return cleanText(metaAuthor);

    const userNameContainer = document.querySelector("[data-testid='User-Name']");
    if (userNameContainer) {
      const handle = Array.from(userNameContainer.querySelectorAll("span"))
        .map((el) => cleanText(el.textContent))
        .find((v) => v && v.startsWith("@"));
      const display = Array.from(userNameContainer.querySelectorAll("span"))
        .map((el) => cleanText(el.textContent))
        .find((v) => v && !v.startsWith("@"));
      return cleanText(display || handle || "");
    }

    return "";
  }

  function extractPublished() {
    const timeEl = document.querySelector("time[datetime]");
    if (timeEl) {
      return cleanText(timeEl.getAttribute("datetime") || "");
    }
    return "";
  }

  function extractSourceUrl() {
    const canonical = document.querySelector("link[rel='canonical']")?.getAttribute("href");
    if (canonical) return canonical;
    return window.location.href;
  }

  function extractByLayeredStrategy() {
    // Highest priority: dedicated longform container used by X article pages.
    let blocks = collectBlocksFromTwitterArticleRichText();
    let used = "x-longform";
    if (blocks.length) {
      return { blocks, extractionLayer: used };
    }

    const semanticRoot = pickBestRoot(semanticContainerCandidates());
    blocks = collectBlocksFromRoot(semanticRoot);
    used = "semantic";

    if (!blocks.length) {
      const xRoot = pickBestRoot(xSpecificCandidates());
      blocks = collectBlocksFromRoot(xRoot);
      used = "x-specific";
    }

    if (!blocks.length) {
      const fallbackRoot = fallbackVisibleRoot();
      blocks = collectBlocksFromRoot(fallbackRoot);
      used = "fallback-visible";
    }

    return { blocks, extractionLayer: used };
  }

  async function waitForArticleContent() {
    await waitForAnySelector(
      [
        "[data-testid='twitterArticleRichTextView']",
        "[data-testid='longformRichTextComponent']",
        "[data-testid='tweetText']",
        "article"
      ],
      6000
    );
  }

  function isSupportedHost() {
    return (
      location.hostname === "x.com" ||
      location.hostname.endsWith(".x.com") ||
      location.hostname === "twitter.com" ||
      location.hostname.endsWith(".twitter.com")
    );
  }

  function isLikelyArticlePath() {
    const path = location.pathname;
    return (
      /\/i\/articles\//i.test(path) ||
      /\/articles\//i.test(path) ||
      /^\/[^/]+\/status\/\d+/i.test(path) ||
      /^\/i\/status\/\d+/i.test(path)
    );
  }

  async function buildExtractionResult() {
    if (!isSupportedHost()) {
      throw new Error("This page is not on x.com or twitter.com.");
    }

    if (!isLikelyArticlePath()) {
      throw new Error(
        "This page is not a supported X article/post URL. Open /i/articles/... or /<user>/status/<id>."
      );
    }

    // X renders this content client-side. Wait briefly for the longform/post body to hydrate.
    await waitForArticleContent();

    const { blocks, extractionLayer } = extractByLayeredStrategy();
    if (!blocks.length) {
      throw new Error(
        "Could not find readable article content on this page. X may have changed their layout."
      );
    }

    return {
      title: extractTitle(),
      author: extractAuthor(),
      published: extractPublished(),
      source: extractSourceUrl(),
      blocks,
      extractionLayer,
      url: location.href
    };
  }

  window.__X2MD_extractArticle = async function __X2MD_extractArticle() {
    try {
      return { ok: true, data: await buildExtractionResult() };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error || "Unknown extraction error")
      };
    }
  };
})();

