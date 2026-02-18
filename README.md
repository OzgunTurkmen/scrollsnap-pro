# ScrollSnap Pro – Full Page Screenshot (Chrome Extension)

A Chrome Extension (Manifest V3) that captures **entire scrollable web pages** by automatically scrolling from top to bottom, taking a screenshot of each viewport slice, and stitching them into a single full-page image.

---

## How to Load (Unpacked)

1. Open **Google Chrome** and navigate to `chrome://extensions/`.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **"Load unpacked"**.
4. Select the `src/` folder inside this project directory.
5. The extension icon will appear in the Chrome toolbar.

---

## How to Use

1. Navigate to any web page you want to capture.
2. Click the **ScrollSnap Pro** icon in the toolbar.
3. (Optional) Adjust settings in the popup.
4. Click **"Full Page Screenshot"**.
5. If a delay is set, a countdown will appear.
6. The extension scrolls through the page automatically, capturing each section.
7. Progress is shown in the popup (e.g., "Capturing 3/18…").
8. Once complete, the stitched image is downloaded automatically.

---

## Settings

| Setting | Description | Default |
|---|---|---|
| **Filename prefix** | Text prepended to the output filename. | `fullpage` |
| **Add timestamp** | Appends date/time to the filename (e.g., `fullpage_2026-02-18_18-05-33.png`). | ON |
| **Delay** | Countdown before capture starts (0, 3, or 5 seconds). Useful for preparing the page. | 0 (no delay) |
| **Hide sticky headers/footers** | Temporarily hides fixed/sticky elements (navigation bars, cookie banners, etc.) during capture to prevent them from appearing in every slice. | ON |
| **Output format** | Choose between **PNG** (lossless) or **JPEG** (lossy, smaller files). | PNG |
| **JPEG quality** | Quality slider from 50 to 100 (only visible when JPEG is selected). Higher = better quality but larger file. | 92 |
| **Scale** | `1x` uses the page's native resolution (× device pixel ratio). `2x` renders at double that resolution for extra-sharp output. Falls back to 1x if the page is too large. | 1x |

---

## Output

- **PNG**: Lossless, best for text-heavy pages and pixel-perfect captures. Extension: `.png`.
- **JPEG**: Smaller file sizes, adjustable quality. Extension: `.jpg`.
- Files are saved via Chrome's download system to your default downloads folder.

### Filename Examples

```
fullpage_2026-02-18_18-05-33.png
fullpage_2026-02-18_18-05-33.jpg
fullpage.png   (when timestamp is disabled)
```

---

## Architecture

```
src/
├── manifest.json     Manifest V3 configuration
├── sw.js             Service worker – orchestrates capture pipeline
├── popup.html        Extension popup UI
├── popup.css         Popup styles
├── popup.js          Popup logic & settings
├── content.js        Content script – page measurement, scrolling, sticky hiding
├── offscreen.html    Offscreen document (for canvas stitching)
├── offscreen.js      Canvas stitching logic
└── icons/
    ├── icon16.png    Toolbar icon (16×16)
    ├── icon48.png    Extension page icon (48×48)
    └── icon128.png   Chrome Web Store icon (128×128)
```

### Data Flow

```
Popup → (message) → Service Worker → (inject) → Content Script
                   → (captureVisibleTab per step)
                   → (message) → Offscreen Document (canvas stitch)
                   → (chrome.downloads) → saved file
```

---

## Permissions

| Permission | Reason |
|---|---|
| `tabs` | Query and interact with the active tab. |
| `activeTab` | Access the currently active tab for capture. |
| `scripting` | Inject the content script programmatically. |
| `downloads` | Save the final stitched image to disk. |
| `storage` | Persist user settings between sessions. |
| `offscreen` | Create an offscreen document for canvas operations (MV3 requirement). |
| `<all_urls>` | Capture any page the user navigates to. |

---

## Known Limitations

- **Cross-origin iframes**: Content inside cross-origin iframes may not render fully or may appear blank, as the browser enforces same-origin restrictions on rendering.
- **Lazy-loading / infinite scroll**: Pages that load content dynamically as the user scrolls may not have all images/content loaded at the time of capture. Some images may appear as placeholders.
- **Parallax effects**: Pages with scroll-dependent parallax animations may look different in the stitched output than when viewed interactively.
- **Videos / canvas animations**: Video elements and animated `<canvas>` elements will be captured as a single frame, which may look inconsistent across slices.
- **Dynamic DOM changes**: Some websites modify their layout or content in response to scroll events, which can cause visual inconsistencies between stitched slices.
- **Very long pages**: Extremely long pages may hit browser memory limits. The extension includes a safety threshold and will fall back to 1x scale or warn the user if the estimated canvas size is too large.
- **Chrome-internal pages**: Pages like `chrome://`, `chrome-extension://`, and the Chrome Web Store cannot be captured due to Chrome security restrictions.
- **Scroll-snap CSS**: Pages that use CSS `scroll-snap` may cause unexpected scroll positions. The extension scrolls by pixel offset, which can conflict with snap points.

---

## Distribution / Production Build

This extension is **production-ready** without any build step. To distribute it outside of developer mode:

### Option 1: Chrome Web Store (Recommended)

1. **Package the extension**:
   ```bash
   # Create a ZIP file of the src/ folder
   cd src/
   # On Windows:
   powershell Compress-Archive -Path * -DestinationPath ../scrollsnap-pro.zip
   # On Mac/Linux:
   zip -r ../scrollsnap-pro.zip *
   ```

2. **Submit to Chrome Web Store**:
   - Go to [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
   - Pay the one-time $5 registration fee
   - Upload the ZIP file
   - Fill in extension details (description, screenshots, etc.)
   - Submit for review (usually takes 1-3 days)

3. **Once approved**, users can install it directly from the Chrome Web Store.

### Option 2: Enterprise/Private Distribution

For private distribution (within an organization):

1. **Package as CRX** (requires a private key):
   ```bash
   # Generate a private key (first time only)
   openssl pkcs8 -topk8 -inform PEM -outform PEM -in key.pem -out key.pem -nocrypt
   
   # Package the extension
   google-chrome --pack-extension=./src --pack-extension-key=./key.pem
   ```

2. **Distribute the CRX file** to users who can drag-and-drop it onto `chrome://extensions/`.

### Option 3: Developer Mode (Current)

Continue using "Load unpacked" in developer mode - suitable for testing and personal use.

---

## Development

This extension requires **no build step**. All code is vanilla JavaScript, HTML, and CSS. Simply edit files in `src/` and reload the extension from `chrome://extensions/` (click the refresh icon on the extension card).

### Quick Package Command

```bash
cd c:\Projects\githun-open-source-project\scrollsnap-pro
powershell Compress-Archive -Path src\* -DestinationPath scrollsnap-pro.zip -Force
```

---

## License

MIT
