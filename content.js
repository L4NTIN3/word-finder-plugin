(async () => {
  const api = typeof browser !== "undefined" ? browser : chrome;

  let keywords = [];
  try {
    const url = api.runtime.getURL("keywords.json");
    const response = await fetch(url);
    const data = await response.json();
    keywords = (data.keywords || [])
      .map((w) => w.trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
  } catch (err) {
    console.error("keywords.json lataus epäonnistui:", err);
    return;
  }

  if (keywords.length === 0) return;

  const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Käytetään Unicode-kirjainrajoja, jotta ä, ö, ü ja ß toimivat oikein
  const pattern = keywords.map(escapeRegex).join("|");
  const regex = new RegExp(`(?<![\\p{L}\\p{N}])(${pattern})(?![\\p{L}\\p{N}])`, "giu");

  const SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEXTAREA",
    "INPUT",
    "SELECT",
    "OPTION",
    "CODE",
    "PRE"
  ]);

  function shouldSkip(node) {
    const parent = node.parentElement;
    if (!parent) return true;
    if (SKIP_TAGS.has(parent.tagName)) return true;
    if (parent.isContentEditable) return true;
    if (parent.classList.contains("de-lang-highlight")) return true;
    return false;
  }

  function highlightTextNode(textNode) {
    const text = textNode.nodeValue;
    if (!text || !text.trim()) return;

    regex.lastIndex = 0;
    if (!regex.test(text)) return;

    regex.lastIndex = 0;
    const fragment = document.createDocumentFragment();
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        fragment.appendChild(
          document.createTextNode(text.slice(lastIndex, match.index))
        );
      }

      const mark = document.createElement("mark");
      mark.className = "de-lang-highlight";
      mark.textContent = match[0];
      fragment.appendChild(mark);

      lastIndex = regex.lastIndex;
    }

    if (lastIndex < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
    }

    textNode.parentNode.replaceChild(fragment, textNode);
  }

  function scanRoot(root) {
    if (!root) return;
    if (root.nodeType === Node.TEXT_NODE) {
      if (!shouldSkip(root)) highlightTextNode(root);
      return;
    }

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return shouldSkip(node)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      }
    });

    const nodes = [];
    let current;
    while ((current = walker.nextNode())) {
      nodes.push(current);
    }
    nodes.forEach(highlightTextNode);
  }

  scanRoot(document.body);

  // Seurataan sivulle myöhemmin ilmestyviä ilmoituksia (esim. LinkedIn, StepStone, Indeed)
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const added of mutation.addedNodes) {
        if (
          added.nodeType === Node.ELEMENT_NODE &&
          added.classList.contains("de-lang-highlight")
        ) {
          continue;
        }
        scanRoot(added);
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
})();