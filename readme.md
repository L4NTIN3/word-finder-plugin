# German Language Highlighter

A Manifest V3 Chrome extension that highlights German-language requirement keywords (in both German and English) on supported job boards. All target words and phrases live in `keywords.json` so you can customize the list without editing the script.

## Files

- `manifest.json` — Extension configuration and allowed job-board URL patterns
- `keywords.json` — Editable list of highlighted words and phrases
- `content.js` — Text scanner and highlighter (supports dynamically loaded job listings)
- `styles.css` — Highlight styling

## Install in Chrome

1. Clone or download this repository to your computer:
   ```bash
   git clone [https://github.com/USERNAME/REPO-NAME.git](https://github.com/USERNAME/REPO-NAME.git)