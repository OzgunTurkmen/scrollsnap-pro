/* ============================================================
 * ScrollSnap Pro – Service Worker (Manifest V3)
 * Orchestrates the full-page screenshot capture pipeline:
 *   popup -> sw -> content script -> captureVisibleTab -> offscreen (stitch) -> download
 * ============================================================ */

// ── State ──────────────────────────────────────────────────────
let captureState = {
  active: false,
  tabId: null,
  aborted: false,
  slices: [],          // base64 data URLs from captureVisibleTab
  settings: {},
  pageInfo: null,
};

// ── Helpers ────────────────────────────────────────────────────

/** Generate a timestamped filename */
function buildFilename(prefix, addTimestamp, format) {
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  if (!addTimestamp) return `${prefix}.${ext}`;
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const ts = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  return `${prefix}_${ts}.${ext}`;
}

/** Ensure the offscreen document exists for canvas stitching */
async function ensureOffscreen() {
  const existing = await chrome.offscreen.hasDocument();
  if (!existing) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['DOM_SCRAPING'],     // MV3 offscreen reason - for canvas operations
      justification: 'Stitch captured slices into a single image using canvas',
    });
  }
}

/** Send a status update to the popup (if open) */
function notifyPopup(data) {
  chrome.runtime.sendMessage({ target: 'popup', ...data }).catch(() => {
    // popup may be closed – ignore
  });
}

/** Small delay helper */
function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Main capture flow ──────────────────────────────────────────

async function startCapture(settings, senderTabId) {
  if (captureState.active) {
    notifyPopup({ type: 'error', message: 'A capture is already in progress.' });
    return;
  }

  // Resolve the active tab
  let tabId = senderTabId;
  if (!tabId) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      notifyPopup({ type: 'error', message: 'No active tab found.' });
      return;
    }
    tabId = tab.id;
  }

  captureState = {
    active: true,
    tabId,
    aborted: false,
    slices: [],
    settings,
    pageInfo: null,
  };

  try {
    // 1) Inject content script programmatically
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });

    // 2) Get page dimensions from content script
    const pageInfo = await sendToContent(tabId, {
      action: 'getPageInfo',
    });
    captureState.pageInfo = pageInfo;

    const { pageWidth, pageHeight, viewportWidth, viewportHeight, dpr } = pageInfo;

    // Determine effective scale
    let scale = settings.scale || 1;
    const MAX_CANVAS_PIXELS = 268_435_456; // ~256 MP safe threshold
    let canvasW = pageWidth * dpr * scale;
    let canvasH = pageHeight * dpr * scale;
    if (canvasW * canvasH > MAX_CANVAS_PIXELS) {
      if (scale > 1) {
        scale = 1;
        canvasW = pageWidth * dpr;
        canvasH = pageHeight * dpr;
        notifyPopup({ type: 'warning', message: 'Page too large for 2x scale. Falling back to 1x.' });
      }
      if (canvasW * canvasH > MAX_CANVAS_PIXELS) {
        notifyPopup({ type: 'error', message: 'Page is extremely large and may cause memory issues. Proceeding with caution.' });
      }
    }

    // 3) Optionally hide sticky elements
    if (settings.hideStickyElements) {
      await sendToContent(tabId, { action: 'hideSticky' });
    }

    // 4) Compute scroll steps
    const stepY = viewportHeight;
    const totalSteps = Math.ceil(pageHeight / stepY);

    notifyPopup({ type: 'progress', current: 0, total: totalSteps, message: `Starting capture (${totalSteps} slices)…` });

    // 5) Save original scroll position
    await sendToContent(tabId, { action: 'saveScroll' });

    // 6) Scroll + capture loop
    for (let i = 0; i < totalSteps; i++) {
      if (captureState.aborted) throw new Error('Capture aborted by user.');

      // Check that the tab is still active
      const currentTab = await chrome.tabs.get(tabId).catch(() => null);
      if (!currentTab) {
        throw new Error('Tab was closed during capture.');
      }

      const y = i * stepY;
      // Scroll to position
      await sendToContent(tabId, { action: 'scrollTo', y });

      // Wait for rendering stability: rAF×2 + 150ms
      await sendToContent(tabId, { action: 'waitStable' });

      // RATE LIMIT FIX: Add delay between captureVisibleTab calls
      // Chrome limits to ~2 calls per second
      if (i > 0) {
        await delay(600); // 600ms delay = max ~1.6 calls/second (safe margin)
      }

      // Capture the visible tab area
      const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
      captureState.slices.push(dataUrl);

      notifyPopup({
        type: 'progress',
        current: i + 1,
        total: totalSteps,
        message: `Capturing ${i + 1}/${totalSteps}…`,
      });
    }

    // 7) Restore scroll + sticky elements
    await sendToContent(tabId, { action: 'restoreScroll' });
    if (settings.hideStickyElements) {
      await sendToContent(tabId, { action: 'restoreSticky' });
    }

    // 8) Stitch in offscreen document
    notifyPopup({ type: 'progress', current: totalSteps, total: totalSteps, message: 'Stitching image…' });

    await ensureOffscreen();

    const stitchResult = await chrome.runtime.sendMessage({
      target: 'offscreen',
      action: 'stitch',
      slices: captureState.slices,
      pageWidth,
      pageHeight,
      viewportWidth,
      viewportHeight,
      dpr,
      scale,
      format: settings.format || 'png',
      quality: settings.quality != null ? settings.quality / 100 : 0.92,
    });

    if (!stitchResult || stitchResult.error) {
      throw new Error(stitchResult?.error || 'Stitching failed.');
    }

    // 9) Download final image
    const filename = buildFilename(
      settings.filenamePrefix || 'fullpage',
      settings.addTimestamp !== false,
      settings.format || 'png'
    );

    await chrome.downloads.download({
      url: stitchResult.dataUrl,
      filename,
      saveAs: false,
    });

    notifyPopup({ type: 'done', message: 'Screenshot saved!' });
  } catch (err) {
    // Always try to restore page state on error
    try {
      await sendToContent(captureState.tabId, { action: 'restoreScroll' });
      if (captureState.settings.hideStickyElements) {
        await sendToContent(captureState.tabId, { action: 'restoreSticky' });
      }
    } catch (_) {
      // content script may already be gone
    }
    notifyPopup({ type: 'error', message: err.message || 'Unknown error during capture.' });
  } finally {
    captureState.active = false;
    captureState.slices = [];
  }
}

// ── Content script messaging helper ────────────────────────────

function sendToContent(tabId, msg) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, msg, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

// ── Tab change detection ───────────────────────────────────────

chrome.tabs.onActivated.addListener((activeInfo) => {
  if (captureState.active && activeInfo.tabId !== captureState.tabId) {
    captureState.aborted = true;
    notifyPopup({ type: 'error', message: 'Tab changed – capture aborted.' });
  }
});

// ── Message handler from popup & offscreen ─────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.target === 'sw') {
    if (msg.action === 'startCapture') {
      // Find the sender tab (popup is not a tab, so we query)
      chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
        startCapture(msg.settings, tab?.id);
      });
      sendResponse({ ok: true });
      return true;
    }
    if (msg.action === 'abort') {
      captureState.aborted = true;
      sendResponse({ ok: true });
      return true;
    }
  }

  // Forward offscreen response – handled via promise in stitch call
  return false;
});

// Handle messages that need async response (stitch result from offscreen)
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.target === 'sw' && msg.action === 'stitchResult') {
    // This path is used when offscreen sends back the result
    sendResponse({ ok: true });
  }
  return false;
});
