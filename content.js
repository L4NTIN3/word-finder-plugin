const POPUP_ID = "de-keyword-alert-host";
const HIGHLIGHT_CLASS = "de-keyword-highlight";
const ACTIVE_HIGHLIGHT_CLASS = "de-keyword-highlight-active";
const HIGHLIGHT_KEYWORDS_FILE = "keywords.json";
const GERMAN_KEYWORDS_FILE = "german_only_keywords.json";
const INVISIBLE_RE = /[\u00ad\u200b\u200c\u200d\ufeff]/;
const WHITESPACE_RE = /[\s\u00a0\u202f\u2009]/;
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION"]);

let highlightRegex = null;
let germanKeywordLookup = new Map();
let dismissed = false;
let isApplying = false;
let scheduled = false;
let pendingRescan = false;
let lastUrl = location.href;
const observedRoots = new WeakSet();

let marksByKeyword = new Map();
let activeKeyword = null;
let activeIndex = -1;
let activeElement = null;

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildNormalizedMap(raw) {
  let normalized = "";
  const indexMap = [];
  let inWhitespace = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (INVISIBLE_RE.test(ch)) continue;

    if (WHITESPACE_RE.test(ch)) {
      if (!inWhitespace) {
        normalized += " ";
        indexMap.push(i);
        inWhitespace = true;
      }
      continue;
    }

    inWhitespace = false;
    normalized += ch;
    indexMap.push(i);
  }

  indexMap.push(raw.length);
  return { normalized, indexMap };
}

function applyHighlightStyle(el, active = false) {
  const bg = active ? "#fb923c" : "#fde047";
  el.style.setProperty("display", "inline", "important");
  el.style.setProperty("background", bg, "important");
  el.style.setProperty("background-color", bg, "important");
  el.style.setProperty("background-image", "none", "important");
  el.style.setProperty("color", "#18181b", "important");
  el.style.setProperty("-webkit-text-fill-color", "#18181b", "important");
  el.style.setProperty("opacity", "1", "important");
  el.style.setProperty("visibility", "visible", "important");
  el.style.setProperty("padding", "1px 3px", "important");
  el.style.setProperty("border-radius", "3px", "important");
  el.style.setProperty("box-decoration-break", "clone", "important");
  el.style.setProperty("-webkit-box-decoration-break", "clone", "important");
  el.style.setProperty("scroll-margin-top", "96px", "important");

  if (active) {
    el.style.setProperty("outline", "2px solid #ea580c", "important");
    el.style.setProperty("outline-offset", "1px", "important");
  } else {
    el.style.removeProperty("outline");
    el.style.removeProperty("outline-offset");
  }
}

async function fetchKeywordList(filename) {
  const url = chrome.runtime.getURL(filename);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${filename} lataus epäonnistui: ${response.status}`);
  }
  const data = await response.json();
  const list = Array.isArray(data.keywords) ? data.keywords : [];
  return [...new Set(list.map((s) => s.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
}

async function loadAllKeywords() {
  const [allList, germanList] = await Promise.all([
    fetchKeywordList(HIGHLIGHT_KEYWORDS_FILE),
    fetchKeywordList(GERMAN_KEYWORDS_FILE)
  ]);

  germanKeywordLookup = new Map();
  for (const kw of germanList) {
    const key = kw.toLowerCase();
    if (!germanKeywordLookup.has(key)) {
      germanKeywordLookup.set(key, kw);
    }
  }

  const combined = [...new Set([...allList, ...germanList])].sort((a, b) => b.length - a.length);
  if (combined.length > 0) {
    const joined = combined.map(escapeRegex).join("|");
    highlightRegex = new RegExp(`(?<![\\p{L}\\p{N}])(?:${joined})(?![\\p{L}\\p{N}])`, "giu");
  }
}

function isInsidePopup(node) {
  const el = node instanceof Element ? node : node?.parentElement;
  return Boolean(el && (el.id === POPUP_ID || el.closest(`#${POPUP_ID}`)));
}

function shouldSkipTextNode(node) {
  const parent = node.parentElement;
  if (!parent) return true;
  if (isInsidePopup(parent)) return true;
  if (parent.classList.contains(HIGHLIGHT_CLASS) || parent.closest(`.${HIGHLIGHT_CLASS}`)) return true;
  if (SKIP_TAGS.has(parent.tagName)) return true;
  if (parent.isContentEditable) return true;
  return !node.nodeValue || !node.nodeValue.trim();
}

function highlightInRoot(root) {
  if (!highlightRegex) return 0;

  let createdCount = 0;

  if (root.querySelectorAll) {
    const existing = root.querySelectorAll(`span.${HIGHLIGHT_CLASS}`);
    for (const el of existing) {
      applyHighlightStyle(el, el === activeElement);
    }
  }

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
      ranges.push({ start, end, term: match[0] });
    }

    if (ranges.length === 0) continue;

    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const { start, end, term } of ranges) {
      if (start > cursor) {
        fragment.appendChild(document.createTextNode(raw.slice(cursor, start)));
      }
      const span = document.createElement("span");
      span.className = HIGHLIGHT_CLASS;
      span.dataset.deTerm = term;
      span.textContent = raw.slice(start, end);
      applyHighlightStyle(span, false);
      fragment.appendChild(span);
      createdCount++;
      cursor = end;
    }
    if (cursor < raw.length) {
      fragment.appendChild(document.createTextNode(raw.slice(cursor)));
    }

    if (node.parentNode) {
      node.parentNode.replaceChild(fragment, node);
    }
  }

  const elements = root.querySelectorAll ? root.querySelectorAll("*") : [];
  for (const el of elements) {
    if (el.id !== POPUP_ID && el.shadowRoot) {
      observeRoot(el.shadowRoot);
      createdCount += highlightInRoot(el.shadowRoot);
    }
  }

  return createdCount;
}

function collectGermanMarks(root, map = new Map()) {
  const spans = root.querySelectorAll ? root.querySelectorAll(`span.${HIGHLIGHT_CLASS}[data-de-term]`) : [];
  for (const span of spans) {
    const canonical = germanKeywordLookup.get(span.dataset.deTerm.toLowerCase());
    if (!canonical) continue;
    if (!map.has(canonical)) {
      map.set(canonical, []);
    }
    map.get(canonical).push(span);
  }

  const elements = root.querySelectorAll ? root.querySelectorAll("*") : [];
  for (const el of elements) {
    if (el.id !== POPUP_ID && el.shadowRoot) {
      collectGermanMarks(el.shadowRoot, map);
    }
  }

  return map;
}

function jumpToOccurrence(term, delta = 1) {
  const list = marksByKeyword.get(term);
  if (!list || list.length === 0) return;

  if (activeElement) {
    activeElement.classList.remove(ACTIVE_HIGHLIGHT_CLASS);
    applyHighlightStyle(activeElement, false);
  }

  if (activeKeyword !== term) {
    activeKeyword = term;
    activeIndex = delta >= 0 ? 0 : list.length - 1;
  } else {
    activeIndex = (activeIndex + delta + list.length) % list.length;
  }

  const target = list[activeIndex];
  activeElement = target;
  target.classList.add(ACTIVE_HIGHLIGHT_CLASS);
  applyHighlightStyle(target, true);
  target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });

  renderPopup();
}

function renderPopup() {
  if (dismissed || marksByKeyword.size === 0) return;

  let host = document.getElementById(POPUP_ID);
  if (!host) {
    host = document.createElement("div");
    host.id = POPUP_ID;
    host.attachShadow({ mode: "open" });
    document.documentElement.appendChild(host);
  }

  const entries = [...marksByKeyword.entries()];
  const totalOccurrences = entries.reduce((sum, [, list]) => sum + list.length, 0);

  const itemsHtml = entries
    .map(([term, list]) => {
      const isSelected = term === activeKeyword;
      const counter = isSelected ? `${activeIndex + 1}/${list.length}` : `${list.length}`;
      return `
        <button
          type="button"
          class="term ${isSelected ? "active" : ""}"
          data-term="${escapeHtml(term)}"
          title="Siirry seuraavaan osumaan: ${escapeHtml(term)}"
        >
          <span class="term-label">${escapeHtml(term)}</span>
          <span class="badge">${counter}</span>
        </button>
      `;
    })
    .join("");

  const navHtml = activeKeyword && marksByKeyword.has(activeKeyword)
    ? `
      <div class="nav">
        <span class="nav-label">${escapeHtml(activeKeyword)} (${activeIndex + 1}/${marksByKeyword.get(activeKeyword).length})</span>
        <div class="nav-buttons">
          <button type="button" class="nav-btn" data-dir="-1" aria-label="Edellinen osuma">&uarr;</button>
          <button type="button" class="nav-btn" data-dir="1" aria-label="Seuraava osuma">&darr;</button>
        </div>
      </div>
    `
    : "";

  host.shadowRoot.innerHTML = `
    <style>
      .box {
        position: fixed;
        top: 16px;
        right: 16px;
        z-index: 2147483647;
        width: 320px;
        max-width: calc(100vw - 32px);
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
        margin-bottom: 8px;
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
      .terms {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        max-height: 160px;
        overflow-y: auto;
      }
      .term {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 8px;
        border-radius: 6px;
        border: 1px solid #3f3f46;
        background: #27272a;
        color: #f4f4f5;
        font: 12px/1.2 system-ui, -apple-system, sans-serif;
        cursor: pointer;
      }
      .term:hover {
        border-color: #fbbf24;
        background: #3f3f46;
      }
      .term.active {
        border-color: #fb923c;
        background: #431407;
        color: #ffedd5;
      }
      .term-label {
        word-break: break-word;
        text-align: left;
      }
      .badge {
        font-size: 11px;
        color: #d4d4d8;
        font-variant-numeric: tabular-nums;
      }
      .nav {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 8px;
        padding-top: 8px;
        border-top: 1px solid #27272a;
        font-size: 12px;
        color: #d4d4d8;
      }
      .nav-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .nav-buttons {
        display: flex;
        gap: 4px;
        flex-shrink: 0;
      }
      .nav-btn {
        width: 24px;
        height: 22px;
        border-radius: 5px;
        border: 1px solid #3f3f46;
        background: #27272a;
        color: #f4f4f5;
        cursor: pointer;
        line-height: 1;
      }
      .nav-btn:hover {
        border-color: #fb923c;
        background: #3f3f46;
      }
    </style>
    <div class="box" role="status" aria-live="polite">
      <div class="header">
        <span>Saksan kielen osumat (${totalOccurrences})</span>
        <button class="close" type="button" aria-label="Sulje">&times;</button>
      </div>
      <div class="terms">${itemsHtml}</div>
      ${navHtml}
    </div>
  `;

  host.shadowRoot.querySelector(".close").addEventListener("click", () => {
    dismissed = true;
    if (activeElement) {
      activeElement.classList.remove(ACTIVE_HIGHLIGHT_CLASS);
      applyHighlightStyle(activeElement, false);
      activeElement = null;
    }
    host.remove();
  });

  host.shadowRoot.querySelectorAll(".term").forEach((btn) => {
    btn.addEventListener("click", () => {
      jumpToOccurrence(btn.dataset.term, 1);
    });
  });

  host.shadowRoot.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (activeKeyword) {
        jumpToOccurrence(activeKeyword, Number(btn.dataset.dir));
      }
    });
  });
}

// Ajastaa skannauksen jokaisen DOM-muutoksen jälkeen seuraavaan ruudunpäivitykseen
function queueScan() {
  pendingRescan = true;
  if (scheduled || isApplying) return;

  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    if (pendingRescan) {
      pendingRescan = false;
      scanPage();
    }
  });
}

function isRelevantMutation(mutation) {
  if (isInsidePopup(mutation.target)) return false;

  if (mutation.type === "characterData") {
    return !mutation.target.parentElement?.classList.contains(HIGHLIGHT_CLASS);
  }

  if (mutation.type === "childList") {
    for (const node of mutation.addedNodes) {
      if (isInsidePopup(node)) continue;
      if (node instanceof Element && node.classList.contains(HIGHLIGHT_CLASS)) continue;
      return true;
    }
  }

  return false;
}

function observeRoot(root) {
  if (!root || observedRoots.has(root)) return;
  observedRoots.add(root);

  const observer = new MutationObserver((mutations) => {
    if (isApplying) {
      pendingRescan = true;
      return;
    }
    if (mutations.some(isRelevantMutation)) {
      queueScan();
    }
  });

  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true
  });
}

function hookSpaNavigation() {
  const onRouteChange = () => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      dismissed = false;
      activeKeyword = null;
      activeIndex = -1;
      activeElement = null;
    }
    queueScan();
  };

  for (const method of ["pushState", "replaceState"]) {
    const original = history[method];
    history[method] = function (...args) {
      const result = original.apply(this, args);
      onRouteChange();
      return result;
    };
  }

  window.addEventListener("popstate", onRouteChange);
  window.addEventListener("hashchange", onRouteChange);
}

function scanPage() {
  if (!document.body || isApplying) return;

  isApplying = true;
  try {
    const added = highlightInRoot(document.body);
    marksByKeyword = collectGermanMarks(document.body);

    if (added > 0) {
      console.debug("[Deutsch Keyword Alert] Väritettiin osumia:", added, [...marksByKeyword.keys()]);
    }

    if (activeKeyword && !marksByKeyword.has(activeKeyword)) {
      activeKeyword = null;
      activeIndex = -1;
      activeElement = null;
    }

    if (!dismissed && marksByKeyword.size > 0) {
      renderPopup();
    }
  } finally {
    isApplying = false;
    if (pendingRescan) {
      queueScan();
    }
  }
}

async function init() {
  await loadAllKeywords();
  observeRoot(document.documentElement);
  hookSpaNavigation();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", queueScan, { once: true });
  } else {
    scanPage();
  }

  window.addEventListener("load", queueScan, { once: true });
}

init().catch((err) => console.error("[Deutsch Keyword Alert]", err));