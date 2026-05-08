# X Article to Markdown

Chrome extension (Manifest V3) that exports an X/Twitter article page to a local `.md` file in Downloads.

## What it does

1. You open an article page on `x.com` or `twitter.com`.
2. You click the extension icon.
3. In the popup, click **Download article as Markdown**.
4. The extension:
   - injects the extractor at runtime (`chrome.scripting.executeScript`)
   - extracts metadata + body blocks with fallback selectors
   - builds Markdown with YAML frontmatter
   - downloads the `.md` file using `chrome.downloads.download`

## Project files

- `manifest.json`: MV3 config, permissions, popup, service worker
- `popup.html`, `popup.css`, `popup.js`: UI + orchestration logic
- `content.js`: layered extraction logic that runs on the current tab
- `utils.js`: markdown/frontmatter/slug helper functions
- `background.js`: receives markdown payload and saves file to Downloads

## How to load in Chrome (local)

1. Open Chrome and go to `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this folder: `x-article-to-markdown`.

## How to test

1. Open a supported X URL, for example:
   - `https://x.com/i/articles/...`
   - `https://x.com/<user>/status/<id>`
2. Click the extension icon.
3. Click **Download article as Markdown**.
4. Confirm a file appears in your Downloads folder.
5. Open the file and verify:
   - YAML frontmatter has `title`, `author`, `published`, `source`
   - content is readable Markdown (headings/paragraphs/lists/quotes/links)

## Known limitations

- X DOM changes can break selectors over time.
- Some pages may have incomplete metadata (author/published date may be blank).
- Markdown conversion is pragmatic (clean readability) rather than perfect visual fidelity.
- This v1 targets X article/post URLs including `/i/articles/...`, `/articles/...`, and `/<user>/status/<id>`.

## Selector maintenance points (if X DOM changes)

Update these areas in `content.js`:

1. `xSpecificCandidates()` selector list
2. `extractAuthor()` user-name selector logic
3. `extractPublished()` time selector logic
4. `isLikelyJunk()` filtering rules
5. `isLikelyArticlePath()` article URL pattern check

## Icons

`icons/icon16.png`, `icons/icon48.png`, and `icons/icon128.png` are placeholders so the extension loads immediately.
Replace them with real branded PNGs when desired.
