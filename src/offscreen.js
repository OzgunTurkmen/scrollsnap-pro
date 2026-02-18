/* ============================================================
 * ScrollSnap Pro – Offscreen Document Script
 * Runs in a hidden offscreen page to perform canvas stitching.
 * Receives slice data URLs from the service worker, draws them
 * onto a single large canvas, and returns the final image.
 * ============================================================ */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.target !== 'offscreen' || msg.action !== 'stitch') return;

  stitchSlices(msg)
    .then((dataUrl) => {
      sendResponse({ dataUrl });
    })
    .catch((err) => {
      sendResponse({ error: err.message || 'Stitching failed.' });
    });

  return true; // async response
});

/**
 * Load an Image from a data URL.
 * @param {string} src - data URL
 * @returns {Promise<HTMLImageElement>}
 */
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error('Failed to load slice image.'));
    img.src = src;
  });
}

/**
 * Stitch captured slices into a single image.
 *
 * @param {object} params
 * @param {string[]} params.slices - array of data URL strings (PNG captures)
 * @param {number} params.pageWidth - CSS page width
 * @param {number} params.pageHeight - CSS page height
 * @param {number} params.viewportWidth - CSS viewport width
 * @param {number} params.viewportHeight - CSS viewport height
 * @param {number} params.dpr - device pixel ratio
 * @param {number} params.scale - user-chosen scale (1 or 2)
 * @param {string} params.format - 'png' or 'jpeg'
 * @param {number} params.quality - 0.0–1.0 (only used for JPEG)
 * @returns {Promise<string>} final image data URL
 */
async function stitchSlices({
  slices,
  pageWidth,
  pageHeight,
  viewportWidth,
  viewportHeight,
  dpr,
  scale,
  format,
  quality,
}) {
  if (!slices || slices.length === 0) {
    throw new Error('No slices to stitch.');
  }

  // The captures from captureVisibleTab are at dpr resolution.
  // Each captured image has pixel dimensions: viewportWidth*dpr x viewportHeight*dpr
  // The final canvas must be: pageWidth*dpr*scale x pageHeight*dpr*scale

  const capturePixelW = viewportWidth * dpr;
  const capturePixelH = viewportHeight * dpr;

  // Final canvas dimensions
  const finalW = Math.round(pageWidth * dpr * scale);
  const finalH = Math.round(pageHeight * dpr * scale);

  // Create canvas
  const canvas = document.createElement('canvas');
  canvas.width = finalW;
  canvas.height = finalH;
  const ctx = canvas.getContext('2d');

  //  Fill with white background (for JPEG transparency handling)
  if (format === 'jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, finalW, finalH);
  }

  const stepY = viewportHeight;

  // Load all slice images
  const images = await Promise.all(slices.map(loadImage));

  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const cssY = i * stepY;

    // Source dimensions (from the captured image)
    const srcX = 0;
    const srcY = 0;
    const srcW = img.naturalWidth;

    // For the last slice, we may have captured more than what remains.
    // We need to crop the source to only include the valid portion.
    const remainingCssH = pageHeight - cssY;
    const isLastSlice = remainingCssH < viewportHeight;

    let srcH = img.naturalHeight;
    if (isLastSlice) {
      // Only take the bottom portion of the last capture that corresponds
      // to the remaining page height.
      // The browser scrolls as far as it can; the visible area stays viewportHeight
      // but the "new" content at the bottom is only remainingCssH pixels.
      // The top of the last capture shows content that was already captured.
      // So we need the BOTTOM remainingCssH*dpr pixels from this capture.
      srcH = Math.round(remainingCssH * dpr);
      // srcY = we take from the bottom of the capture
    }

    // Destination coordinates on the final canvas
    const dstX = 0;
    let dstY, dstW, dstH, actualSrcY;

    if (isLastSlice) {
      // Draw the bottom portion of this slice at the correct position
      actualSrcY = img.naturalHeight - srcH;
      dstY = Math.round(cssY * dpr * scale);
      dstW = Math.round(pageWidth * dpr * scale);
      dstH = Math.round(remainingCssH * dpr * scale);
    } else {
      actualSrcY = 0;
      dstY = Math.round(cssY * dpr * scale);
      dstW = Math.round(viewportWidth * dpr * scale);
      dstH = Math.round(viewportHeight * dpr * scale);
    }

    ctx.drawImage(
      img,
      srcX,
      actualSrcY,
      srcW,
      srcH,
      dstX,
      dstY,
      dstW,
      dstH
    );
  }

  // Export final image
  if (format === 'jpeg') {
    return canvas.toDataURL('image/jpeg', quality);
  }
  return canvas.toDataURL('image/png');
}
