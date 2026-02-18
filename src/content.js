/* ============================================================
 * ScrollSnap Pro – Content Script
 * Injected programmatically into the target tab.
 * Handles: page measurement, scrolling, stability waits,
 *          sticky element hiding/restoring.
 * ============================================================ */

(() => {
  // Guard against multiple injections
  if (window.__scrollSnapProInjected) return;
  window.__scrollSnapProInjected = true;

  // ── Saved state ────────────────────────────────────────────
  let savedScrollX = 0;
  let savedScrollY = 0;
  let hiddenElements = []; // { element, previousStyle }

  // ── Message handler ────────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    switch (msg.action) {
      case 'getPageInfo':
        sendResponse(getPageInfo());
        break;

      case 'scrollTo':
        window.scrollTo(0, msg.y);
        sendResponse({ ok: true });
        break;

      case 'waitStable':
        waitForStability().then(() => sendResponse({ ok: true }));
        return true; // async response

      case 'saveScroll':
        savedScrollX = window.scrollX;
        savedScrollY = window.scrollY;
        sendResponse({ ok: true });
        break;

      case 'restoreScroll':
        window.scrollTo(savedScrollX, savedScrollY);
        sendResponse({ ok: true });
        break;

      case 'hideSticky':
        hideStickyElements();
        sendResponse({ ok: true });
        break;

      case 'restoreSticky':
        restoreStickyElements();
        sendResponse({ ok: true });
        break;

      default:
        sendResponse({ error: 'Unknown action: ' + msg.action });
    }
  });

  // ── Page info ──────────────────────────────────────────────

  function getPageInfo() {
    const body = document.body;
    const html = document.documentElement;

    // Use the maximum of various measurements for full page dimensions
    const pageWidth = Math.max(
      body.scrollWidth || 0,
      body.offsetWidth || 0,
      html.scrollWidth || 0,
      html.offsetWidth || 0,
      html.clientWidth || 0
    );
    const pageHeight = Math.max(
      body.scrollHeight || 0,
      body.offsetHeight || 0,
      html.scrollHeight || 0,
      html.offsetHeight || 0,
      html.clientHeight || 0
    );

    return {
      pageWidth,
      pageHeight,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      dpr: window.devicePixelRatio || 1,
    };
  }

  // ── Stability wait ─────────────────────────────────────────
  // Two requestAnimationFrame calls + 150ms delay to let the
  // browser finish painting after a scroll.

  function waitForStability() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          // Increased delay for better stability (was 150ms, now 250ms)
          setTimeout(resolve, 250);
        });
      });
    });
  }

  // ── Sticky element hiding ──────────────────────────────────

  function hideStickyElements() {
    hiddenElements = [];
    const allElements = document.querySelectorAll('*');
    const vh = window.innerHeight;

    allElements.forEach((el) => {
      try {
        const style = getComputedStyle(el);
        const position = style.position;

        if (position !== 'fixed' && position !== 'sticky') return;

        // Only hide elements smaller than half the viewport (likely headers/footers)
        const rect = el.getBoundingClientRect();
        if (rect.height >= vh * 0.5) return;

        // Check if element is near the top or bottom edge
        const nearTop = rect.top <= 10;
        const nearBottom = Math.abs(rect.bottom - vh) <= 10;
        if (!nearTop && !nearBottom) return;

        // Store previous inline style and hide
        hiddenElements.push({
          element: el,
          previousVisibility: el.style.visibility,
          previousPointerEvents: el.style.pointerEvents,
        });
        el.style.setProperty('visibility', 'hidden', 'important');
        el.style.setProperty('pointer-events', 'none', 'important');
      } catch (_) {
        // Skip elements that throw (e.g., cross-origin iframes)
      }
    });
  }

  function restoreStickyElements() {
    hiddenElements.forEach(({ element, previousVisibility, previousPointerEvents }) => {
      try {
        if (previousVisibility) {
          element.style.visibility = previousVisibility;
        } else {
          element.style.removeProperty('visibility');
        }
        if (previousPointerEvents) {
          element.style.pointerEvents = previousPointerEvents;
        } else {
          element.style.removeProperty('pointer-events');
        }
      } catch (_) {
        // Element may have been removed from DOM
      }
    });
    hiddenElements = [];
  }
})();
