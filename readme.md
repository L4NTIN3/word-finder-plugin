# German Language Highlighter

A Manifest V3 Chrome extension that highlights German-language requirement keywords (in both German and English) on supported job boards. All target words and phrases live in `keywords.json` so you can customize the list without editing the script.

## Step 1: Clone or download the repository

Clone the repository using Git:

```bash
git clone https://github.com/USERNAME/REPO-NAME.git
```

Or download it without Git:

1. Click the green **Code** button on the GitHub repository page.
2. Click **Download ZIP**.
3. Extract the ZIP archive to a permanent folder on your computer (for example, `Documents/german-language-highlighter`). Do not delete or move this folder after installing, because Chrome loads the extension directly from it.

## Step 2: Check the folder contents

Open the cloned or extracted folder and verify that these four files sit directly next to each other:

- `manifest.json` — Extension configuration and allowed job-board URL patterns
- `keywords.json` — Editable list of highlighted words and phrases
- `content.js` — Text scanner and highlighter (supports dynamically loaded job listings)
- `styles.css` — Highlight styling

If those four files are inside a subfolder (for example, `saksa-korostin`), remember that subfolder—you will select it in Step 5.

## Step 3: Open Chrome's Extensions page

1. Open Google Chrome.
2. Type `chrome://extensions` into the address bar and press **Enter**.
3. If you use another Chromium browser, open `edge://extensions` (Edge) or `brave://extensions` (Brave) instead.

## Step 4: Turn on Developer mode

1. Find the **Developer mode** toggle in the top-right corner of the `chrome://extensions` page.
2. Switch it **ON**.
3. Three buttons appear in the top-left toolbar: **Load unpacked**, **Pack extension**, and **Update**.

## Step 5: Load the unpacked extension

1. Click **Load unpacked**.
2. Select the folder that directly contains `manifest.json` (select the folder itself, not an individual file inside it).
3. Click **Select** / **Open**.
4. Confirm that **Saksan kielen korostin** appears in the list and that the toggle switch in the bottom-right corner of its card is **ON**.

## Step 6: Pin the extension to the toolbar (optional)

1. Click the puzzle-piece **Extensions** icon next to Chrome's address bar.
2. Click the **Pin** icon next to **Saksan kielen korostin** for quick access.

## Step 7: Open a supported job board and test it

1. Navigate to any job board listed in `manifest.json` (for example, `stepstone.de`, `indeed.de`, `linkedin.com`, or `arbeitsagentur.de`).
2. If the page was already open before you installed the extension, refresh it (`Cmd + R` on macOS or `Ctrl + R` on Windows/Linux).
3. Matching German-language requirement words and phrases are highlighted in yellow.

## Step 8: Customize keywords or allowed websites

1. To change highlighted terms, open `keywords.json` and edit the `"keywords"` array. Matching is case-insensitive, and longer phrases match before shorter words. Keep valid JSON: put a comma between entries and no trailing comma after the last entry.
2. To add or remove websites, open `manifest.json` and update the URL patterns (for example, `"*://*.example.de/*"`) in both `content_scripts[0].matches` and `web_accessible_resources[0].matches`. Keep both arrays identical so `keywords.json` can load on every allowed site.
3. Save the file.
4. Go back to `chrome://extensions` and click the **Reload** (circular arrow) icon on the **Saksan kielen korostin** card.
5. Refresh the open job-board tab.

## Step 9: Disable temporarily or uninstall

1. To turn highlighting off temporarily, open `chrome://extensions`, switch the toggle on the **Saksan kielen korostin** card **OFF**, and refresh the job-board tab to clear existing highlights.
2. To uninstall completely, open `chrome://extensions` and click **Remove** on the **Saksan kielen korostin** card.

## Troubleshooting

- **"Manifest file is missing or unreadable":** You selected a parent directory instead of the folder directly containing `manifest.json`, or `manifest.json` contains a JSON syntax error (such as a missing quote or an extra trailing comma).
- **No words are highlighted:** Check that the extension is switched **ON** at `chrome://extensions`, confirm the site matches an entry in both `matches` arrays in `manifest.json`, click **Reload** on the extension card, and refresh the page.
- **Extension stops working after moving files:** Remove the old card on `chrome://extensions` and repeat Step 5 with the new folder location.