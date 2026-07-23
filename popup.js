'use strict';

const stage = document.getElementById('stage');
const footer = document.getElementById('footer');

/** App state */
let tabInfo = null;
let listing = null;          // { title, pageUrl, images: [{key, thumb, full}] }
let selected = new Set();    // keys of images to download
let downloadTotal = 0;
let downloadDone = 0;

/* ------------------------------------------------------------------ *
 *  Icons (inline, no external requests)
 * ------------------------------------------------------------------ */
const ICON = {
  loupe: `<svg viewBox="0 0 48 48" width="34" height="34" fill="none"><circle cx="20" cy="20" r="13" stroke="currentColor" stroke-width="3"/><line x1="29" y1="29" x2="40" y2="40" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>`,
  check: `<svg viewBox="0 0 16 16"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  expand: `<svg viewBox="0 0 16 16"><path d="M6 2H2v4M10 14h4v-4M2 2l5 5M14 14l-5-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  download: `<svg viewBox="0 0 20 20" width="15" height="15"><path d="M10 3v10M6 9l4 4 4-4M4 16h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  tickBig: `<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7.5 12.5l3 3 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

/* ------------------------------------------------------------------ *
 *  Injected page-scan function
 *  IMPORTANT: this function is serialized and run inside the Etsy
 *  tab via chrome.scripting.executeScript — it cannot reference
 *  anything from popup.js's outer scope.
 * ------------------------------------------------------------------ */
function scanEtsyListingInPage() {
  function parseEtsyImageUrl(url) {
    const m = url.match(/^(.*\/)il_(?:\d+x\d*N?|fullxfull)\.(.+)$/i);
    if (!m) return null;
    const [, prefix, rest] = m;
    return {
      key: rest,
      thumb: prefix + 'il_170x135.' + rest,
      full: prefix + 'il_fullxfull.' + rest,
    };
  }

  const EXCLUDE_URL = ['/isla/', 'avatar', 'shop_icon', 'social_ecard', '/reviews/'];

  // Known/likely structural hooks for the primary photo gallery, tried in
  // order. If one matches, scanning is scoped strictly to that container.
  const GALLERY_SELECTORS = [
    '[data-carousel-pane-list]',
    '[data-component="listing-page-image-carousel"]',
    '[data-listing-page-image-carousel]',
    '.listing-page-image-carousel-component',
    '[data-carousel-pane]',
    '[data-buy-box-listing-id] [data-carousel-pane-list]',
  ];

  // Text that marks the start of a cross-sell / recommendation section.
  // Anything at or after this point in the page is never scanned.
  const BOUNDARY_TEXT =
    /you may also like|similar item|related search|more from this shop|explore related|also viewed|also bought|customers also|other items? (you|from)|shop announcements|meet (the seller|your seller)|shop policies|reviews for this shop|explore more like this|from other shops/i;

  // Containers that are cross-sell/recommendation modules, wherever they
  // appear on the page.
  const BAD_ANCESTOR_SELECTOR =
    '[class*="related" i], [class*="similar" i], [class*="recommend" i], ' +
    '[class*="also-viewed" i], [class*="cross-sell" i], [class*="crosssell" i], ' +
    '[class*="upsell" i], [class*="review" i], [class*="shop-home" i], ' +
    '[id*="related" i], [id*="similar" i], [id*="review" i], ' +
    '[data-recs], [data-recommendation], [aria-label*="related" i], ' +
    '[aria-label*="similar" i], [aria-label*="you may also like" i], ' +
    '[aria-label*="review" i]';

  function findBoundaryNode() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, null);
    let node;
    while ((node = walker.nextNode())) {
      if (/^H[1-4]$/.test(node.tagName)) {
        const text = (node.textContent || '').trim();
        if (text && BOUNDARY_TEXT.test(text)) return node;
      }
    }
    return null;
  }

  function findGalleryRoot() {
    for (const sel of GALLERY_SELECTORS) {
      try {
        const el = document.querySelector(sel);
        if (el) return el;
      } catch (e) {
        /* invalid selector in this Etsy build, skip */
      }
    }
    return null;
  }

  const galleryRoot = findGalleryRoot();
  const boundary = galleryRoot ? null : findBoundaryNode();
  const scanRoot = galleryRoot || document.body;

  function isUsable(el) {
    if (!galleryRoot && boundary) {
      const rel = el.compareDocumentPosition(boundary);
      // exclude anything at/after the boundary node in document order
      if (!(rel & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
    }
    if (!galleryRoot && el.closest && el.closest(BAD_ANCESTOR_SELECTOR)) return false;
    return true;
  }

  const raw = new Set();

  scanRoot.querySelectorAll('img').forEach((img) => {
    if (!isUsable(img)) return;
    [
      img.src,
      img.currentSrc,
      img.getAttribute('data-src'),
      img.getAttribute('data-src-zoom-image'),
      img.getAttribute('data-src-delayed'),
    ].forEach((v) => v && raw.add(v));

    const srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset');
    if (srcset) {
      srcset.split(',').forEach((part) => {
        const url = part.trim().split(' ')[0];
        if (url) raw.add(url);
      });
    }
  });

  scanRoot.querySelectorAll('[style*="background-image"]').forEach((el) => {
    if (!isUsable(el)) return;
    const m = el.style.backgroundImage.match(/url\((['"]?)(.*?)\1\)/);
    if (m) raw.add(m[2]);
  });

  scanRoot.querySelectorAll('[data-full-image],[data-image-url],[data-zoom-image]').forEach((el) => {
    if (!isUsable(el)) return;
    ['data-full-image', 'data-image-url', 'data-zoom-image'].forEach((attr) => {
      const v = el.getAttribute(attr);
      if (v) raw.add(v);
    });
  });

  // The og:image meta tag always reflects the listing's own primary photo,
  // regardless of gallery scoping, so it's safe to include unconditionally.
  document
    .querySelectorAll('meta[property="og:image"], meta[name="og:image"]')
    .forEach((m) => {
      if (m.content) raw.add(m.content);
    });

  const found = new Map();
  raw.forEach((url) => {
    if (!url || url.indexOf('etsystatic.com') === -1) return;
    if (EXCLUDE_URL.some((bad) => url.indexOf(bad) !== -1)) return;
    const parsed = parseEtsyImageUrl(url);
    if (!parsed) return;
    if (!found.has(parsed.key)) found.set(parsed.key, parsed);
  });

  let title = '';
  const h1 = document.querySelector('h1');
  if (h1) title = h1.textContent.trim();
  if (!title) title = document.title.split('|')[0].split(' - ')[0].trim();
  if (!title) title = 'etsy-listing';

  return {
    title,
    pageUrl: location.href,
    scopedToGallery: !!galleryRoot,
    images: Array.from(found.values()),
  };
}

/* ------------------------------------------------------------------ *
 *  Helpers
 * ------------------------------------------------------------------ */
function slugify(str, max = 48) {
  return (
    str
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max) || 'etsy-listing'
  );
}

function extOf(url) {
  const m = url.match(/\.(jpg|jpeg|png|gif|webp|bmp)(?:$|[?#])/i);
  return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
}

function isEtsyListingTab(url) {
  return !!url && /(^https?:\/\/)([a-z0-9-]+\.)?etsy\.com\//i.test(url);
}

/* ------------------------------------------------------------------ *
 *  Renderers
 * ------------------------------------------------------------------ */
function renderNotEtsy() {
  footer.hidden = true;
  stage.innerHTML = `
    <div class="state">
      <div style="color:var(--mist)">${ICON.loupe}</div>
      <h2>Open an Etsy listing</h2>
      <p>Navigate to any product listing page on etsy.com, then reopen Loupe to pull its photos in full resolution.</p>
    </div>`;
}

function renderReady() {
  footer.hidden = true;
  stage.innerHTML = `
    <div class="state">
      <div style="color:var(--safelight)">${ICON.loupe}</div>
      <h2>Ready to scan this listing</h2>
      <p>Loupe will find every product photo on the page and convert each one to its original full-resolution file.</p>
      <div class="url-chip">${tabInfo.title || tabInfo.url}</div>
      <button class="btn btn-primary" id="scanBtn" style="margin-top:6px">Scan This Listing</button>
    </div>`;
  document.getElementById('scanBtn').addEventListener('click', runScan);
}

function renderScanning() {
  footer.hidden = true;
  stage.innerHTML = `
    <div class="state">
      <div class="spinner"></div>
      <h2>Scanning listing…</h2>
      <p>Reading the page and locating original-resolution sources.</p>
    </div>`;
}

function renderNoImages() {
  footer.hidden = true;
  stage.innerHTML = `
    <div class="state">
      <div style="color:var(--mist)">${ICON.loupe}</div>
      <h2>No photos found</h2>
      <p>This page may still be loading its images, or Etsy may have changed its layout. Try scrolling through the photo carousel once, then scan again.</p>
      <button class="btn btn-ghost" id="retryBtn">Scan Again</button>
    </div>`;
  document.getElementById('retryBtn').addEventListener('click', runScan);
}

function renderError(message) {
  footer.hidden = true;
  stage.innerHTML = `
    <div class="state">
      <div style="color:var(--safelight)">${ICON.loupe}</div>
      <h2>Something went wrong</h2>
      <p>${message}</p>
      <button class="btn btn-ghost" id="retryBtn">Try Again</button>
    </div>`;
  document.getElementById('retryBtn').addEventListener('click', runScan);
}

function renderResults() {
  const imgs = listing.images;

  stage.innerHTML = `
    <div class="toolbar">
      <div class="count"><b>${imgs.length}</b> photo${imgs.length === 1 ? '' : 's'} found
        <span class="dims">FULL RESOLUTION · ORIGINAL FILES</span>
      </div>
      <button class="btn-link" id="toggleAllBtn">${selected.size === imgs.length ? 'Deselect all' : 'Select all'}</button>
    </div>
    <div class="sheet" id="sheet"></div>
  `;

  const sheet = document.getElementById('sheet');
  imgs.forEach((img, i) => {
    const cell = document.createElement('div');
    cell.className = 'frame' + (selected.has(img.key) ? ' selected' : '');
    cell.dataset.key = img.key;
    cell.innerHTML = `
      <span class="num">${String(i + 1).padStart(2, '0')}</span>
      <img src="${img.thumb}" loading="lazy" referrerpolicy="no-referrer" />
      <button class="expand" title="Open full size" data-url="${img.full}">${ICON.expand}</button>
      <span class="check">${ICON.check}</span>
    `;
    cell.addEventListener('click', (e) => {
      if (e.target.closest('.expand')) return;
      toggleSelect(img.key, cell);
    });
    cell.querySelector('.expand').addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.tabs.create({ url: e.currentTarget.dataset.url });
    });
    sheet.appendChild(cell);
  });

  document.getElementById('toggleAllBtn').addEventListener('click', () => {
    if (selected.size === imgs.length) {
      selected.clear();
    } else {
      imgs.forEach((im) => selected.add(im.key));
    }
    renderResults();
  });

  renderDownloadFooter();
}

function toggleSelect(key, cell) {
  if (selected.has(key)) {
    selected.delete(key);
    cell.classList.remove('selected');
  } else {
    selected.add(key);
    cell.classList.add('selected');
  }
  const toggleAllBtn = document.getElementById('toggleAllBtn');
  if (toggleAllBtn) {
    toggleAllBtn.textContent = selected.size === listing.images.length ? 'Deselect all' : 'Select all';
  }
  renderDownloadFooter();
}

function renderDownloadFooter() {
  footer.hidden = false;
  footer.innerHTML = `
    <button class="btn btn-primary" id="downloadBtn" ${selected.size === 0 ? 'disabled' : ''}>
      ${ICON.download} Download ${selected.size || ''} Photo${selected.size === 1 ? '' : 's'}
    </button>
  `;
  const btn = document.getElementById('downloadBtn');
  if (btn) btn.addEventListener('click', startDownload);
}

function renderDownloading() {
  footer.hidden = false;
  footer.innerHTML = `
    <div class="progress-label"><span>Downloading originals…</span><span id="progressCount">${downloadDone} / ${downloadTotal}</span></div>
    <div class="progress-wrap"><div class="progress-bar" id="progressBar" style="width:0%"></div></div>
    <button class="btn btn-primary" disabled><div class="spinner"></div>&nbsp;Saving…</button>
  `;
}

function updateDownloadProgress() {
  const pct = downloadTotal ? Math.round((downloadDone / downloadTotal) * 100) : 0;
  const bar = document.getElementById('progressBar');
  const count = document.getElementById('progressCount');
  if (bar) bar.style.width = pct + '%';
  if (count) count.textContent = `${downloadDone} / ${downloadTotal}`;
}

function renderDone(folder) {
  footer.hidden = false;
  footer.innerHTML = `
    <div class="done">
      <div class="tick">${ICON.tickBig}</div>
      <div>
        <h3>${downloadDone} photo${downloadDone === 1 ? '' : 's'} saved</h3>
        <p>Saved to <span class="path">Downloads/${folder}/</span></p>
      </div>
    </div>
    <button class="btn btn-ghost" id="resetBtn" style="width:100%; margin-top:12px; justify-content:center;">Scan Another Listing</button>
  `;
  document.getElementById('resetBtn').addEventListener('click', () => {
    listing = null;
    selected = new Set();
    renderReady();
  });
}

/* ------------------------------------------------------------------ *
 *  Actions
 * ------------------------------------------------------------------ */
async function runScan() {
  renderScanning();
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tabInfo.id },
      func: scanEtsyListingInPage,
    });
    listing = result;
    if (!listing || !listing.images || listing.images.length === 0) {
      renderNoImages();
      return;
    }
    selected = new Set(listing.images.map((im) => im.key));
    renderResults();
  } catch (err) {
    console.error(err);
    renderError('Loupe couldn\u2019t read this page. Refresh the Etsy tab and try again.');
  }
}

async function startDownload() {
  const folder = 'Etsy-' + slugify(listing.title);
  const toGet = listing.images.filter((im) => selected.has(im.key));
  downloadTotal = toGet.length;
  downloadDone = 0;
  renderDownloading();

  const pending = new Map(); // downloadId -> true

  function onChanged(delta) {
    if (!pending.has(delta.id)) return;
    if (delta.state && delta.state.current === 'complete') {
      pending.delete(delta.id);
      downloadDone += 1;
      updateDownloadProgress();
      maybeFinish();
    } else if (delta.state && delta.state.current === 'interrupted') {
      pending.delete(delta.id);
      downloadDone += 1; // count it so the run still finishes
      updateDownloadProgress();
      maybeFinish();
    }
  }

  function maybeFinish() {
    if (pending.size === 0 && downloadDone >= downloadTotal) {
      chrome.downloads.onChanged.removeListener(onChanged);
      renderDone(folder);
    }
  }

  chrome.downloads.onChanged.addListener(onChanged);

  for (let i = 0; i < toGet.length; i++) {
    const im = toGet[i];
    const filename = `${folder}/${slugify(listing.title, 40)}-${String(i + 1).padStart(2, '0')}.${extOf(im.full)}`;
    try {
      const id = await chrome.downloads.download({
        url: im.full,
        filename,
        conflictAction: 'uniquify',
        saveAs: false,
      });
      pending.set(id, true);
    } catch (err) {
      console.error('download failed', im.full, err);
      downloadDone += 1;
      updateDownloadProgress();
    }
  }

  // Edge case: nothing ever got queued successfully.
  if (pending.size === 0) {
    chrome.downloads.onChanged.removeListener(onChanged);
    renderDone(folder);
  }
}

/* ------------------------------------------------------------------ *
 *  Init
 * ------------------------------------------------------------------ */
(async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabInfo = tab || {};
  if (!isEtsyListingTab(tabInfo.url)) {
    renderNotEtsy();
    return;
  }
  renderReady();
})();
