'use strict';
/* Photo manager for Shetty Fashion World.
   Lets the store team add, delete and reorder product photos. Needs the ADMIN_API_KEY from the server's .env file.
   Photos are shrunk to at most 1000 pixels in the browser before they are uploaded, so phone photos stay small. */
(function () {
  const API = '/api';
  const MAX_SIDE = 1000;
  const QUALITY = 0.82;
  const app = document.getElementById('app');
  const $ = (s, r = document) => r.querySelector(s);
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ESC[c]);
  const imgId = (url) => url.split('/').pop();

  const keyStore = {
    get() { try { return sessionStorage.getItem('sfw_admin_key') || ''; } catch (e) { return ''; } },
    set(v) { try { sessionStorage.setItem('sfw_admin_key', v); } catch (e) { /* storage blocked */ } },
    del() { try { sessionStorage.removeItem('sfw_admin_key'); } catch (e) { /* storage blocked */ } },
  };

  let KEY = keyStore.get();
  let products = [];
  let onlyMissing = false;
  let query = '';
  let busy = false;

  function toast(msg, kind) {
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), 4200);
  }

  // ---------- API ----------
  function apiError(status, message) { const e = new Error(message); e.status = status; return e; }

  async function call(path, opts) {
    const o = opts || {};
    const headers = { 'x-admin-key': KEY };
    if (o.contentType) headers['Content-Type'] = o.contentType;
    let res;
    try {
      res = await fetch(API + path, { method: o.method || 'GET', headers, body: o.body });
    } catch (e) {
      throw apiError(0, 'Could not reach the store. Check your internet connection.');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) throw apiError(res.status, (data && data.error) || 'Something went wrong.');
    return data;
  }

  async function loadProducts() {
    const all = [];
    for (let page = 1; page < 50; page++) {
      const r = await call(`/products?limit=50&page=${page}`);
      all.push(...r.items);
      if (all.length >= r.total || !r.items.length) break;
    }
    products = all.map((p) => ({ id: p.id, name: p.name, category: p.category, type: p.type, images: p.images || [] }));
  }

  // ---------- lock screen ----------
  function lockScreen(message) {
    $('#lock-btn').hidden = true;
    app.innerHTML = `<section class="panel narrow" aria-labelledby="lk">
      <h1 id="lk">Photo manager</h1>
      <p class="muted">Add photos to your products. Enter the admin key (the <strong>ADMIN_API_KEY</strong> value from your server's .env file).</p>
      <form id="key-form" novalidate>
        <div class="field"><label for="k">Admin key</label><input id="k" type="password" autocomplete="current-password"></div>
        <p class="form-error" role="alert">${esc(message || '')}</p>
        <button class="btn primary" type="submit">Unlock</button>
      </form></section>`;
    const k = $('#k'); if (k) k.focus();
  }

  async function unlock(key) {
    KEY = key;
    try {
      await call('/admin/check');
      await loadProducts();
      keyStore.set(KEY);
      renderShell();
    } catch (e) {
      KEY = ''; keyStore.del();
      lockScreen(e.status === 401 || e.status === 403 ? 'That key is not correct.' : e.message);
    }
  }

  // ---------- main screen ----------
  function renderShell() {
    $('#lock-btn').hidden = false;
    app.innerHTML = `<div class="admin-head">
        <h1>Product photos</h1>
        <p id="count" aria-live="polite"></p>
        <div class="admin-tools">
          <input type="search" id="filter-q" placeholder="Find a product" aria-label="Find a product" value="${esc(query)}">
          <label class="check"><input type="checkbox" id="only-missing" ${onlyMissing ? 'checked' : ''}> Only products without photos</label>
          <label class="btn primary file-btn">Upload many photos<input type="file" id="bulk-input" multiple accept="image/jpeg,image/png,image/webp"></label>
        </div>
        <p class="hint">Bulk upload: name each file with the product number, for example <strong>12.jpg</strong>. Add <strong>-2</strong>, <strong>-3</strong> for more photos of the same product (<strong>12-2.jpg</strong>). The first photo is the main one. Portrait photos (4 wide, 5 tall) look best. Up to 6 photos per product.</p>
        <div id="bulk-report" role="status"></div>
      </div>
      <div class="admin-grid" id="admin-grid"></div>`;
    renderGrid();
  }

  function renderCount() {
    const withPhotos = products.filter((p) => p.images.length).length;
    const c = $('#count');
    if (c) c.innerHTML = `<strong>${withPhotos}</strong> of ${products.length} products have photos.`;
  }

  function visibleProducts() {
    const q = query.trim().toLowerCase();
    return products.filter((p) => (!onlyMissing || !p.images.length)
      && (!q || `${p.id} ${p.name} ${p.category} ${p.type}`.toLowerCase().includes(q)));
  }

  function cardHtml(p) {
    const thumbs = p.images.length
      ? p.images.map((u, i) => `<figure class="athumb"><img src="${esc(API + u)}" alt="Photo ${i + 1} of ${esc(p.name)}" loading="lazy">
          <figcaption>${i === 0 ? '<span class="main-tag">Main</span>' : `<button type="button" class="link-btn" data-action="main" data-img="${esc(imgId(u))}" data-id="${p.id}">Make main</button>`}
          <button type="button" class="link-btn danger-text" data-action="delete" data-img="${esc(imgId(u))}" data-id="${p.id}" aria-label="Delete photo ${i + 1} of ${esc(p.name)}">Delete</button></figcaption></figure>`).join('')
      : '<p class="muted noimg">No photos yet</p>';
    return `<article class="acard ${p.images.length ? '' : 'no-photo'}" id="p-${p.id}" data-id="${p.id}">
      <div class="acard-top"><span class="pid" title="Product number">#${p.id}</span>
        <div><strong>${esc(p.name)}</strong><div class="muted">${esc(p.category)}, ${esc(p.type)}</div></div></div>
      <div class="athumbs">${thumbs}</div>
      <label class="btn ghost small file-btn">Add photos<input type="file" multiple accept="image/jpeg,image/png,image/webp" data-add="${p.id}" aria-label="Add photos to ${esc(p.name)}"></label>
      <p class="status" role="status"></p></article>`;
  }

  function renderGrid() {
    renderCount();
    const g = $('#admin-grid');
    if (!g) return;
    const list = visibleProducts();
    g.innerHTML = list.length ? list.map(cardHtml).join('') : '<p class="muted">No products match.</p>';
  }

  function renderCard(p) {
    renderCount();
    const old = document.getElementById('p-' + p.id);
    if (!old) return;
    const status = $('.status', old);
    const keep = status ? { text: status.textContent, cls: status.className } : null;
    old.outerHTML = cardHtml(p);
    const fresh = document.getElementById('p-' + p.id);
    if (fresh && keep) { const s = $('.status', fresh); s.textContent = keep.text; s.className = keep.cls; }
  }

  function setStatus(id, text, kind) {
    const card = document.getElementById('p-' + id);
    const s = card && $('.status', card);
    if (s) { s.textContent = text; s.className = 'status ' + (kind || ''); }
  }

  // ---------- photos: shrink in the browser, then upload ----------
  async function prepare(file) {
    let bmp;
    try {
      bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (e) {
      throw new Error('This file is not a photo the browser can read. Use JPG, PNG or WebP.');
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';           // transparent PNGs get a white background
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    if (bmp.close) bmp.close();
    return new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process this photo.'))), 'image/jpeg', QUALITY);
    });
  }

  async function uploadOne(product, file) {
    const blob = await prepare(file);
    const r = await call(`/products/${product.id}/images`, { method: 'POST', contentType: 'image/jpeg', body: blob });
    product.images.push(r.url);
  }

  function keyRejected() {
    KEY = ''; keyStore.del();
    lockScreen('The admin key was not accepted. Enter it again.');
  }

  async function addFiles(product, files, label) {
    const list = Array.from(files);
    let done = 0; let failed = 0; let lastError = '';
    for (let i = 0; i < list.length; i++) {
      setStatus(product.id, `${label || 'Uploading'} photo ${i + 1} of ${list.length}...`);
      try {
        await uploadOne(product, list[i]);
        done += 1;
      } catch (e) {
        if (e.status === 401 || e.status === 403) { keyRejected(); return { done, failed: list.length - done }; }
        failed += 1; lastError = e.message;
        if (e.status === 409) break;       // photo limit reached, no point trying the rest
      }
    }
    renderCard(product);
    if (failed) setStatus(product.id, `${done} added, ${failed} not added: ${lastError}`, 'err');
    else setStatus(product.id, done === 1 ? 'Photo added.' : `${done} photos added.`, 'ok');
    return { done, failed };
  }

  // Bulk: files named 12.jpg, 12-2.jpg ... go to the product with that number
  async function bulkUpload(files) {
    const report = $('#bulk-report');
    const skipped = [];
    const groups = new Map();
    for (const f of Array.from(files)) {
      const m = f.name.match(/^(\d+)(?:[-_ ](\d+))?\.(jpe?g|png|webp)$/i);
      if (!m) { skipped.push(`${f.name}: name it like 12.jpg or 12-2.jpg`); continue; }
      const product = products.find((p) => p.id === Number(m[1]));
      if (!product) { skipped.push(`${f.name}: there is no product number ${Number(m[1])}`); continue; }
      if (!groups.has(product.id)) groups.set(product.id, { product, files: [] });
      groups.get(product.id).files.push({ f, n: Number(m[2] || 1) });
    }
    // 12.jpg is photo 1, 12-2.jpg is photo 2, and so on. Sort by that number, not by text (a "-" sorts before a ".").
    for (const g of groups.values()) g.files = g.files.sort((a, b) => a.n - b.n || a.f.name.localeCompare(b.f.name)).map((x) => x.f);
    let added = 0; let n = 0;
    for (const g of groups.values()) {
      n += 1;
      report.textContent = `Uploading photos for product ${g.product.id} (${n} of ${groups.size})...`;
      const r = await addFiles(g.product, g.files, 'Uploading');
      added += r.done;
      if (r.failed) skipped.push(`product ${g.product.id}: ${r.failed} photo(s) not added, see its card`);
      if (!KEY) return;
    }
    report.innerHTML = `<div class="alert ${skipped.length ? '' : 'ok'}" ${skipped.length ? '' : 'style="border-color:var(--good);color:var(--good)"'}>
      <strong>${added} photo${added === 1 ? '' : 's'} added to ${groups.size} product${groups.size === 1 ? '' : 's'}.</strong>
      ${skipped.length ? `<br>Skipped:<ul>${skipped.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}</div>`;
    if (!skipped.length) report.firstElementChild.className = 'banner';
  }

  // ---------- events ----------
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'key-form') {
      e.preventDefault();
      const v = $('#k').value.trim();
      if (!v) { $('#key-form .form-error').textContent = 'Enter the admin key.'; return; }
      unlock(v);
    }
  });

  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'only-missing') { onlyMissing = t.checked; renderGrid(); return; }
    if (t.id === 'bulk-input' || t.dataset.add) {
      if (busy || !t.files || !t.files.length) return;
      busy = true;
      const files = Array.from(t.files);
      t.value = '';
      try {
        if (t.id === 'bulk-input') await bulkUpload(files);
        else await addFiles(products.find((p) => p.id === Number(t.dataset.add)), files, 'Uploading');
      } finally { busy = false; }
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'filter-q') { query = e.target.value; renderGrid(); }
  });

  document.addEventListener('click', async (e) => {
    if (e.target.id === 'lock-btn') { KEY = ''; keyStore.del(); products = []; lockScreen(''); return; }
    const el = e.target.closest('[data-action]');
    if (!el || busy) return;
    const product = products.find((p) => p.id === Number(el.dataset.id));
    if (!product) return;
    const id = el.dataset.img;
    const url = `/images/${id}`;
    if (el.dataset.action === 'delete') {
      if (!window.confirm('Delete this photo? This cannot be undone.')) return;
      busy = true;
      try {
        await call(`/images/${id}`, { method: 'DELETE' });
        product.images = product.images.filter((u) => u !== url);
        renderCard(product); setStatus(product.id, 'Photo deleted.', 'ok');
      } catch (err) {
        if (err.status === 401 || err.status === 403) keyRejected(); else setStatus(product.id, err.message, 'err');
      } finally { busy = false; }
    } else if (el.dataset.action === 'main') {
      busy = true;
      try {
        await call(`/images/${id}/main`, { method: 'POST' });
        product.images = [url].concat(product.images.filter((u) => u !== url));
        renderCard(product); setStatus(product.id, 'Main photo changed.', 'ok');
      } catch (err) {
        if (err.status === 401 || err.status === 403) keyRejected(); else setStatus(product.id, err.message, 'err');
      } finally { busy = false; }
    }
  });

  // ---------- start ----------
  if (KEY) unlock(KEY); else lockScreen('');
})();
