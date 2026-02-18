/* ============================================================
 * ScrollSnap Pro – Popup Script
 * Handles UI interactions, settings persistence, and
 * communication with the service worker.
 * ============================================================ */

// ── DOM References ─────────────────────────────────────────────
const btnCapture = document.getElementById('btnCapture');
const btnAbort = document.getElementById('btnAbort');
const statusArea = document.getElementById('statusArea');
const statusMessage = document.getElementById('statusMessage');
const progressBar = document.getElementById('progressBar');
const progressFill = document.getElementById('progressFill');
const countdownOverlay = document.getElementById('countdownOverlay');
const countdownNumber = document.getElementById('countdownNumber');

// Settings elements
const elPrefix = document.getElementById('filenamePrefix');
const elTimestamp = document.getElementById('addTimestamp');
const elDelay = document.getElementById('delay');
const elSticky = document.getElementById('hideStickyElements');
const elFormat = document.getElementById('format');
const elQuality = document.getElementById('quality');
const elQualityValue = document.getElementById('qualityValue');
const elQualityRow = document.getElementById('qualityRow');
const elScale = document.getElementById('scale');

// ── Settings persistence ───────────────────────────────────────

const SETTINGS_KEY = 'scrollsnap_settings';

function readSettings() {
  return {
    filenamePrefix: elPrefix.value.trim() || 'fullpage',
    addTimestamp: elTimestamp.checked,
    delay: parseInt(elDelay.value, 10),
    hideStickyElements: elSticky.checked,
    format: elFormat.value,
    quality: parseInt(elQuality.value, 10),
    scale: parseInt(elScale.value, 10),
  };
}

function applySettings(s) {
  if (!s) return;
  if (s.filenamePrefix != null) elPrefix.value = s.filenamePrefix;
  if (s.addTimestamp != null) elTimestamp.checked = s.addTimestamp;
  if (s.delay != null) elDelay.value = String(s.delay);
  if (s.hideStickyElements != null) elSticky.checked = s.hideStickyElements;
  if (s.format != null) elFormat.value = s.format;
  if (s.quality != null) {
    elQuality.value = String(s.quality);
    elQualityValue.textContent = s.quality;
  }
  if (s.scale != null) elScale.value = String(s.scale);
  toggleQualityVisibility();
}

function saveSettings() {
  chrome.storage.local.set({ [SETTINGS_KEY]: readSettings() });
}

function loadSettings() {
  chrome.storage.local.get(SETTINGS_KEY, (data) => {
    applySettings(data[SETTINGS_KEY]);
  });
}

// ── Quality row visibility ─────────────────────────────────────

function toggleQualityVisibility() {
  elQualityRow.classList.toggle('hidden', elFormat.value !== 'jpeg');
}

elFormat.addEventListener('change', () => {
  toggleQualityVisibility();
  saveSettings();
});

elQuality.addEventListener('input', () => {
  elQualityValue.textContent = elQuality.value;
  saveSettings();
});

// Save on any settings change
[elPrefix, elTimestamp, elDelay, elSticky, elScale].forEach((el) => {
  el.addEventListener('change', saveSettings);
  if (el.tagName === 'INPUT' && el.type === 'text') {
    el.addEventListener('input', saveSettings);
  }
});

// ── UI helpers ─────────────────────────────────────────────────

function showStatus(msg, type = '') {
  statusArea.classList.remove('hidden');
  statusMessage.textContent = msg;
  statusMessage.className = 'status-message' + (type ? ' ' + type : '');
}

function showProgress(current, total) {
  progressBar.classList.remove('hidden');
  const pct = Math.round((current / total) * 100);
  progressFill.style.width = pct + '%';
}

function hideProgress() {
  progressBar.classList.add('hidden');
  progressFill.style.width = '0%';
}

function setCapturing(active) {
  btnCapture.disabled = active;
  btnAbort.classList.toggle('hidden', !active);
  if (!active) hideProgress();
}

// ── Countdown ──────────────────────────────────────────────────

function runCountdown(seconds) {
  return new Promise((resolve) => {
    if (seconds <= 0) { resolve(); return; }
    countdownOverlay.classList.remove('hidden');
    let remaining = seconds;
    countdownNumber.textContent = remaining;
    const iv = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(iv);
        countdownOverlay.classList.add('hidden');
        resolve();
      } else {
        countdownNumber.textContent = remaining;
      }
    }, 1000);
  });
}

// ── Capture trigger ────────────────────────────────────────────

btnCapture.addEventListener('click', async () => {
  const settings = readSettings();
  setCapturing(true);
  showStatus('Preparing…');

  // Run countdown if delay > 0
  await runCountdown(settings.delay);

  // Send capture request to service worker
  chrome.runtime.sendMessage({
    target: 'sw',
    action: 'startCapture',
    settings,
  });
});

// ── Abort button ───────────────────────────────────────────────

btnAbort.addEventListener('click', () => {
  chrome.runtime.sendMessage({ target: 'sw', action: 'abort' });
  showStatus('Capture cancelled.', 'warning');
  setCapturing(false);
});

// ── Listen for status updates from service worker ──────────────

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== 'popup') return;

  switch (msg.type) {
    case 'progress':
      showStatus(msg.message);
      if (msg.total) showProgress(msg.current, msg.total);
      break;

    case 'done':
      showStatus(msg.message, 'success');
      setCapturing(false);
      break;

    case 'error':
      showStatus(msg.message, 'error');
      setCapturing(false);
      break;

    case 'warning':
      showStatus(msg.message, 'warning');
      break;
  }
});

// ── Init ───────────────────────────────────────────────────────
loadSettings();
toggleQualityVisibility();
