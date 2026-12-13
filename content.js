const POPUP_ID = "de-keyword-alert-host";
const HIGHLIGHT_CLASS = "de-keyword-highlight";
const HIGHLIGHT_STYLE_ID = "de-keyword-highlight-style";
const HIGHLIGHT_KEYWORDS_FILE = "keywords.json";
const GERMAN_KEYWORDS_FILE = "german_only_keywords.json";
const INVISIBLE_RE = /[\u00ad\u200b\u200c\u200d\ufeff]/;
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION", "MARK"]);

let highlightKeywords = [];
let highlightRegex = null;
let germanKeywords = [];
let dismissed = false;
let isApplying = false;

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeText(text) {
  return text.replace(/[\u00ad\u200b\u200c\u200d\ufeff]/g, "");
}

// Muodostaa normalisoidun merkkijonon ja indeksikartan alkuperäiseen tekstisolmuun,
// jotta esim. "Deutsch\u00adkenntnisse" värittyy kokonaan oikeasta kohdasta
function buildNormalizedMap(raw) {
  let normalized = "";
  const indexMap = [];
  for (let i = 0; i < raw.length; i++) {
    if (!INVISIBLE_RE.test(raw[i])) {
      normalized += raw[i];
      indexMap.push(i);
    }
  }
  indexMap.push(raw.length);
  return { normalized, indexMap };
}

async function fetchKeywordList(filename) {
  const url = chrome.runtime.getURL(filename);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${filename} lataus epäonnistui: ${response.status}`);
  }
  const data = await response.json();
  const list = Array.isArray(data.keywords) ? data.keywords : [];
  return [...new Set(list)].sort((a, b) => b.length - a.length);
}

async function loadAllKeywords() {
  const [allList, germanList] = await Promise.all([
    fetchKeywordList(HIGHLIGHT_KEYWORDS_FILE),
    fetchKeywordList(GERMAN_KEYWORDS_FILE)
  ]);

  highlightKeywords = allList;
  germanKeywords = germanList;

  if (highlightKeywords.length > 0) {
    const joined = highlightKeywords.map(escapeRegex).join("|");
    highlightRegex = new RegExp(`(?<![\\p{L}\\p{N}])(?:${joined})(?![\\p{L}\\p{N}])`, "gu");
  }
}

function ensureHighlightStyle(root) {
  if (root.getElementById && root.getElementById(HIGHLIGHT_STYLE_ID)) return;
  if (root.querySelector && root.querySelector(`#${HIGHLIGHT_STYLE_ID}`)) return;

  const style = document.createElement("style");
  style.id = HIGHLIGHT_STYLE_ID;
  style.textContent = `
    mark.${HIGHLIGHT_CLASS} {
      background-color: #fde047;
      color: #18181b;
      padding: 0 2px;
      border-radius: 3px;
      font: inherit;
    }
  `;
  const target = root === document ? (document.head || document.documentElement) : root;
  target.appendChild(style);
}

function shouldSkipTextNode(node) {
  const parent = node.parentElement;
  if (!parent) return true;
  if (parent.id === POPUP_ID || parent.closest(`#${POPUP_ID}`)) return true;
  if (parent.classList.contains(HIGHLIGHT_CLASS)) return true;
  if (SKIP_TAGS.has(parent.tagName)) return true;
  if (parent.isContentEditable) return true;
  return !node.nodeValue || !node.nodeValue.trim();
}

function highlightInRoot(root) {
  if (!highlightRegex) return;
  ensureHighlightStyle(root === document.body ? document : root);

  const textNodes = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return shouldSkipTextNode(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    }
  });

  let current;
  while ((current = walker.nextNode())) {
    textNodes.push(current);
  }

  for (const node of textNodes) {
    const raw = node.nodeValue;
    const { normalized, indexMap } = buildNormalizedMap(raw);
    highlightRegex.lastIndex = 0;

    const ranges = [];
    let match;
    while ((match = highlightRegex.exec(normalized)) !== null) {
      const start = indexMap[match.index];
      const end = indexMap[match.index + match[0].length];
      ranges.push([start, end]);
    }

    if (ranges.length === 0) continue;

    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const [start, end] of ranges) {
      if (start > cursor) {
        fragment.appendChild(document.createTextNode(raw.slice(cursor, start)));
      }
      const mark = document.createElement("mark");
      mark.className = HIGHLIGHT_CLASS;
      mark.textContent = raw.slice(start, end);
      fragment.appendChild(mark);
      cursor = end;
    }
    if (cursor < raw.length) {
      fragment.appendChild(document.createTextNode(raw.slice(cursor)));
    }

    node.parentNode.replaceChild(fragment, node);
  }

  // Käsittelee myös avoimet Shadow DOM -komponentit (yleisiä XINGissä)
  const elements = root.querySelectorAll ? root.querySelectorAll("*") : [];
  for (const el of elements) {
    if (el.id !== POPUP_ID && el.shadowRoot) {
      highlightInRoot(el.shadowRoot);
    }
  }
}

function collectVisibleText(root) {
  const chunks = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || parent.id === POPUP_ID || parent.closest(`#${POPUP_ID}`)) {
        return NodeFilter.FILTER_REJECT;
      }
      const tag = parent.tagName;
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") {
        return NodeFilter.FILTER_REJECT;
      }
      return node.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });

  let current;
  while ((current = walker.nextNode())) {
    chunks.push(current.nodeValue);
  }

  const elements = root.querySelectorAll ? root.querySelectorAll("*") : [];
  for (const el of elements) {
    if (el.id !== POPUP_ID && el.shadowRoot) {
      chunks.push(collectVisibleText(el.shadowRoot));
    }
  }

  return normalizeText(chunks.join(" "));
}

function findGermanMatches(text) {
  const found = new Set();

  for (const kw of germanKeywords) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(kw)}(?![\\p{L}\\p{N}])`, "u");
    if (pattern.test(text)) {
      found.add(kw);
    }
  }

  return [...found];
}

function renderPopup(matches) {
  if (dismissed || matches.length === 0) return;

  let host = document.getElementById(POPUP_ID);
  if (!host) {
    host = document.createElement("div");
    host.id = POPUP_ID;
    host.attachShadow({ mode: "open" });
    document.documentElement.appendChild(host);
  }

  const preview = matches.slice(0, 5).join(", ");
  const extra = matches.length > 5 ? ` (+${matches.length - 5})` : "";

  host.shadowRoot.innerHTML = `
    <style>
      .box {
        position: fixed;
        top: 16px;
        right: 16px;
        z-index: 2147483647;
        max-width: 320px;
        padding: 12px 14px;
        border-radius: 10px;
        background: #18181b;
        color: #f4f4f5;
        font: 13px/1.4 system-ui, -apple-system, sans-serif;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
        border: 1px solid #f59e0b;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        font-weight: 600;
        color: #fbbf24;
        margin-bottom: 4px;
      }
      .close {
        background: none;
        border: none;
        color: #a1a1aa;
        font-size: 16px;
        line-height: 1;
        cursor: pointer;
        padding: 0 2px;
      }
      .close:hover {
        color: #ffffff;
      }
      .matches {
        color: #e4e4e7;
        word-break: break-word;
      }
    </style>
    <div class="box" role="status" aria-live="polite">
      <div class="header">
        <span>Saksan kielen vaatimus (${matches.length})</span>
        <button class="close" type="button" aria-label="Sulje">&times;</button>
      </div>
      <div class="matches">${preview}${extra}</div>
    </div>
  `;

  host.shadowRoot.querySelector(".close").addEventListener("click", () => {
    dismissed = true;
    host.remove();
  });
}

function scanPage() {
  if (isApplying || !document.body) return;
  isApplying = true;
  try {
    highlightInRoot(document.body);

    if (!dismissed && germanKeywords.length > 0) {
      const text = collectVisibleText(document.body);
      const matches = findGermanMatches(text);
      if (matches.length > 0) {
        renderPopup(matches);
      }
    }
  } finally {
    isApplying = false;
  }
}

async function init() {
  await loadAllKeywords();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scanPage, { once: true });
  } else {
    scanPage();
  }

  let timer = null;
  const observer = new MutationObserver(() => {
    if (isApplying) return;
    clearTimeout(timer);
    timer = setTimeout(scanPage, 400);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
}

init().catch((err) => console.error("[Deutsch Keyword Alert]", err));