'use strict';
/* Shetty Fashion World storefront.
   Plain JavaScript, no build step. Talks to the API gateway through /api (nginx forwards it).
   Every value that comes from the server or the customer is escaped before it goes into the page. */
(function () {
  const API = '/api';
  const app = document.getElementById('app');

  // ---------- small helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ESC[c]);
  const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const inr = (n) => money.format(Number(n) || 0);
  const when = (t) => new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const first = (n) => String(n || 'there').trim().split(/\s+/)[0];
  const digits = (v, max) => String(v || '').replace(/\D/g, '').slice(0, max);

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* storage blocked */ } },
  };

  const ICON = {
    shirts: '👔', 't-shirts': '👕', jeans: '👖', 'ethnic-wear': '🥻', jackets: '🧥', suits: '🧥', activewear: '🩳',
    sarees: '🥻', kurtis: '👚', lehengas: '👗', dresses: '👗', tops: '👚', dungarees: '👖', sweaters: '🧶', hoodies: '🧥',
    watches: '⌚', bags: '👜', belts: '🪢', sunglasses: '🕶️', jewellery: '💍', wallets: '👛', caps: '🧢', scarves: '🧣',
    'formal-accessories': '👔', 'hair-accessories': '🎀', sneakers: '👟', sandals: '🩴', 'formal-shoes': '👞', heels: '👠',
  };
  const CAT_ICON = { clothing: '👕', accessories: '✨', footwear: '👟' };
  const GRADS = [
    ['#f7dccf', '#efb6a0'], ['#dbe5f8', '#b3c5ee'], ['#f6e5b8', '#ecc874'], ['#d6edde', '#a7d6bd'],
    ['#ecd8f2', '#d4aedf'], ['#fcd7de', '#f2afbf'], ['#dde0f8', '#bac0f0'], ['#fbe7cf', '#f1c898'],
  ];
  const icon = (p) => ICON[p.type] || CAT_ICON[p.category] || '🛍️';
  const grad = (id) => GRADS[Math.abs(Number(id) || 0) % GRADS.length];
  // A product tile: the coloured icon is always there underneath, and the real photo (if the product has one) covers it.
  // If a photo fails to load, it is removed and the tile shows again (see the 'error' listener at the bottom).
  const imgUrl = (u) => (!u ? '' : /^https?:\/\//i.test(u) ? u : API + u);

  const tile = (p, cls, tag) => {
    const g = grad(p.productId || p.id);
    const photo = p.image ? `<img src="${esc(imgUrl(p.image))}" alt="" loading="lazy" decoding="async" data-photo="1">` : '';
    return `<div class="tile ${cls || ''}" style="--g1:${g[0]};--g2:${g[1]}" aria-hidden="true"><span class="tile-icon">${icon(p)}</span>${photo}${tag ? `<span class="tile-tag">${esc(tag)}</span>` : ''}</div>`;
  };

  // Product page picture: the main photo plus small pictures to switch between photos.
  function gallery(p, tag) {
    const imgs = p.images || [];
    if (!imgs.length) return tile(p, 'big', tag);
    const g = grad(p.id);
    return `<div class="gallery">
      <div class="tile big" style="--g1:${g[0]};--g2:${g[1]}"><span class="tile-icon" aria-hidden="true">${icon(p)}</span>
        <img id="main-photo" src="${esc(imgUrl(imgs[0]))}" alt="${esc(p.name)}" decoding="async" data-photo="1">${tag ? `<span class="tile-tag">${esc(tag)}</span>` : ''}</div>
      ${imgs.length > 1 ? `<div class="thumbs" role="group" aria-label="Photos of ${esc(p.name)}">${imgs.map((u, i) =>
        `<button type="button" class="thumb ${i === 0 ? 'on' : ''}" data-action="photo" data-src="${esc(imgUrl(u))}" aria-label="Show photo ${i + 1} of ${imgs.length}" aria-pressed="${i === 0}"><img src="${esc(imgUrl(u))}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
    </div>`;
  }

  const STATUS = {
    PENDING_PAYMENT: 'Waiting for payment', PAYMENT_FAILED: 'Payment failed', CONFIRMED: 'Order confirmed', SHIPPED: 'Shipped',
    OUT_FOR_DELIVERY: 'Out for delivery', DELIVERED: 'Delivered', CANCELLED: 'Cancelled',
  };
  const PAY_METHOD = { CREDIT_CARD: 'Credit card', DEBIT_CARD: 'Debit card', UPI: 'UPI', COD: 'Pay on delivery' };
  const PAY_STATUS = { PAID: 'Paid', COD_PENDING: 'To be paid on delivery', REFUNDED: 'Refunded', CANCELLED: 'Cancelled', FAILED: 'Failed', PENDING: 'Pending' };
  const STEPS = ['CONFIRMED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'];
  const STATES = ['Andhra Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
    'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Odisha', 'Punjab', 'Rajasthan', 'Tamil Nadu', 'Telangana', 'Uttar Pradesh',
    'Uttarakhand', 'West Bengal'];

  // ---------- session ----------
  const S = { token: store.get('sfw_token'), user: null, cartCount: 0, categories: null, methods: null, then: null, preferAddr: null };
  try { S.user = JSON.parse(store.get('sfw_user') || 'null'); } catch (e) { S.user = null; }
  if (!S.token) S.user = null;
  const loggedIn = () => Boolean(S.token && S.user);

  function saveSession(token, user) {
    S.token = token; S.user = user;
    store.set('sfw_token', token); store.set('sfw_user', JSON.stringify(user));
  }

  function logout(expired) {
    S.token = null; S.user = null;
    store.del('sfw_token'); store.del('sfw_user');
    setCartCount(0); renderHeader();
    if (expired) toast('Your session has ended. Log in again to continue.', 'err');
    if (/^#\/(cart|checkout|orders)/.test(location.hash)) route();
    else if (!expired) { if (location.hash === '#/' || !location.hash) route(); else location.hash = '#/'; }
  }

  // ---------- API ----------
  function apiError(status, message, data) {
    const e = new Error(message); e.status = status; e.data = data || null; return e;
  }

  async function api(path, opts) {
    const o = opts || {};
    const headers = {};
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    if (S.token && o.auth !== false) headers.Authorization = 'Bearer ' + S.token;
    let res;
    try {
      res = await fetch(API + path, { method: o.method || 'GET', headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
    } catch (e) {
      throw apiError(0, 'Could not reach the store. Check your internet connection and try again.');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (res.status === 401 && S.token && o.auth !== false) logout(true);
    if (!res.ok) throw apiError(res.status, (data && data.error) || 'Something went wrong. Please try again.', data);
    return data;
  }

  // ---------- header, toasts, modal ----------
  function renderBadge() {
    const b = $('#cart-badge');
    b.hidden = !S.cartCount;
    b.textContent = S.cartCount;
    $('#cart-link').setAttribute('aria-label', S.cartCount ? `Cart, ${S.cartCount} items` : 'Cart');
  }
  const setCartCount = (n) => { S.cartCount = Number(n) || 0; renderBadge(); };

  function renderHeader() {
    const acc = $('#account');
    if (loggedIn()) {
      acc.innerHTML = `<button class="link-btn" data-action="toggle-menu" aria-haspopup="true" aria-expanded="false" id="acc-btn">Hi, <span class="acc-name">${esc(first(S.user.name))}</span></button>
        <div class="menu" id="acc-menu" hidden><a href="#/orders">My orders</a><button type="button" data-action="logout">Log out</button></div>`;
    } else {
      acc.innerHTML = '<button class="link-btn" data-action="open-login">Log in</button>';
    }
    renderBadge();
  }

  function markNav(path, p) {
    let key = '';
    if (path === '/' && !p.q) key = p.category ? 'c:' + p.category : p.gender ? 'g:' + p.gender : 'all';
    $$('#cat-nav a').forEach((a) => a.classList.toggle('on', a.dataset.nav === key));
    const si = $('#search-input');
    if (path === '/') si.value = p.q || ''; else if (document.activeElement !== si) si.value = '';
  }

  function toast(msg, kind, link) {
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.innerHTML = `<span>${esc(msg)}</span>${link ? `<a href="${esc(link.href)}">${esc(link.label)}</a>` : ''}`;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), 4200);
  }

  let lastFocus = null;
  let loginTimer = null;
  function openModal(title, inner) {
    if (!$('#modal-root .modal')) lastFocus = document.activeElement;
    $('#modal-root').innerHTML = `<div class="backdrop" data-action="backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <button class="modal-x" data-action="close-modal" aria-label="Close">&times;</button><h2 id="modal-title">${esc(title)}</h2>${inner}</div></div>`;
    const f = $('#modal-root input'); if (f) f.focus();
  }
  function closeModal() {
    clearInterval(loginTimer);
    if (!$('#modal-root .modal')) return;
    $('#modal-root').innerHTML = '';
    if (lastFocus && lastFocus.isConnected) lastFocus.focus();
  }

  async function withBusy(btn, label, fn) {
    if (!btn || btn.disabled) return fn();
    const old = btn.innerHTML;
    btn.disabled = true; btn.textContent = label;
    try { return await fn(); } finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
  }

  // ---------- login (OTP) ----------
  function openLogin(then) {
    S.then = then || null;
    loginStepPhone('');
  }
  function requireLogin(fn) { if (loggedIn()) return fn(); openLogin(fn); }

  function loginStepPhone(prefill, error) {
    clearInterval(loginTimer);
    openModal('Log in or sign up', `
      <p class="muted">We will send a one-time code to your mobile number. No password needed.</p>
      <form data-form="otp-request" novalidate>
        <div class="field"><label for="lp">Mobile number</label>
          <div class="phone"><span>+91</span><input id="lp" name="phone" inputmode="numeric" autocomplete="tel-national" maxlength="10" value="${esc(prefill)}" placeholder="10-digit number"></div></div>
        <p class="form-error" role="alert">${esc(error || '')}</p>
        <button class="btn primary block" type="submit">Send code</button>
      </form>`);
  }

  function loginStepOtp(phone, devOtp, error) {
    openModal('Enter the code', `
      <p class="muted">We sent a 6-digit code to +91 ${esc(phone)}. It is valid for 5 minutes.</p>
      ${devOtp ? `<div class="dev-otp">Test mode: your code is <strong>${esc(devOtp)}</strong></div>` : ''}
      <form data-form="otp-verify" data-phone="${esc(phone)}" novalidate>
        <div class="field"><label for="lo">6-digit code</label><input id="lo" name="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${esc(devOtp || '')}"></div>
        <div class="field"><label for="ln">Your name <span class="hint">(only if you are new here)</span></label><input id="ln" name="name" autocomplete="name" maxlength="80"></div>
        <div class="field"><label for="le">Email <span class="hint">(optional)</span></label><input id="le" name="email" type="email" autocomplete="email" maxlength="120"></div>
        <p class="form-error" role="alert">${esc(error || '')}</p>
        <button class="btn primary block" type="submit">Verify and log in</button>
      </form>
      <div class="modal-links"><button type="button" class="link-btn" data-action="change-number">Change number</button>
        <button type="button" class="link-btn" id="resend" data-action="resend" data-phone="${esc(phone)}" disabled>Resend code</button></div>`);
    let n = 30;
    clearInterval(loginTimer);
    const tick = () => {
      const b = $('#resend');
      if (!b) { clearInterval(loginTimer); return; }
      if (n > 0) { b.disabled = true; b.textContent = `Resend code in ${n}s`; n -= 1; } else { b.disabled = false; b.textContent = 'Resend code'; clearInterval(loginTimer); }
    };
    tick(); loginTimer = setInterval(tick, 1000);
  }

  async function requestOtp(phone, isResend) {
    try {
      const r = await api('/auth/request-otp', { method: 'POST', body: { phone }, auth: false });
      loginStepOtp(phone, r.devOtp);
    } catch (e) {
      if (isResend) toast(e.message, 'err'); else loginStepPhone(phone, e.message);
    }
  }

  async function verifyOtp(form) {
    const phone = form.dataset.phone;
    const otp = digits(form.otp.value, 6);
    const err = $('.form-error', form);
    if (otp.length !== 6) { err.textContent = 'Enter the 6-digit code.'; return; }
    const body = { phone, otp };
    const nameVal = form.elements.namedItem('name').value.trim();
    const emailVal = form.elements.namedItem('email').value.trim();
    if (nameVal) body.name = nameVal;
    if (emailVal) body.email = emailVal;
    const btn = $('button[type=submit]', form);
    await withBusy(btn, 'Checking...', async () => {
      try {
        const r = await api('/auth/verify-otp', { method: 'POST', body, auth: false });
        saveSession(r.token, { id: r.user.id, name: r.user.name, email: r.user.email, phone: r.user.phone });
        closeModal(); renderHeader();
        toast(r.isNewUser ? `Welcome, ${first(r.user.name)}.` : `Welcome back, ${first(r.user.name)}.`);
        try { const c = await api(`/cart/${r.user.id}`); setCartCount(c.summary.itemCount); } catch (e) { /* cart count is optional */ }
        const then = S.then; S.then = null;
        if (then) then(); else route();
      } catch (e) { err.textContent = e.message; }
    });
  }

  // ---------- router ----------
  let routeSeq = 0;
  const paint = (seq, html) => {
    if (seq !== routeSeq) return false;
    app.innerHTML = html; app.classList.remove('is-loading'); return true;
  };

  async function route() {
    const seq = ++routeSeq;
    const raw = location.hash.slice(1) || '/';
    const qi = raw.indexOf('?');
    const path = qi < 0 ? raw : raw.slice(0, qi);
    const params = Object.fromEntries(new URLSearchParams(qi < 0 ? '' : raw.slice(qi + 1)));
    closeModal();
    markNav(path, params);
    app.classList.add('is-loading');
    let m;
    try {
      if (path === '/') await shopView(seq, params);
      else if ((m = path.match(/^\/product\/(\d+)$/))) await productView(seq, m[1]);
      else if (path === '/cart') await cartView(seq);
      else if (path === '/checkout') await checkoutView(seq);
      else if (path === '/orders') await ordersView(seq);
      else if ((m = path.match(/^\/orders\/([A-Za-z0-9]+)$/))) await orderView(seq, m[1], params);
      else paint(seq, errorView(apiError(404, 'That page does not exist.')));
    } catch (e) {
      paint(seq, errorView(e));
    }
    if (seq === routeSeq) {
      document.title = (app.dataset.title ? app.dataset.title + ' | ' : '') + 'Shetty Fashion World';
      window.scrollTo(0, 0);
    }
  }

  const setTitle = (t) => { app.dataset.title = t || ''; };

  function loginPrompt(msg) {
    setTitle('Log in');
    return `<div class="empty"><h1>${esc(msg)}</h1><p class="muted">Log in with the one-time code we send to your mobile number.</p>
      <button class="btn primary" data-action="open-login" data-then="route">Log in</button></div>`;
  }

  function errorView(e) {
    if (e.status === 401) return loginPrompt('Log in to continue');
    setTitle('');
    if (e.status === 404) {
      return `<div class="empty"><h1>We could not find that</h1><p class="muted">${esc(e.message)}</p><a class="btn primary" href="#/">Back to the shop</a></div>`;
    }
    return `<div class="empty"><h1>Something went wrong</h1><p class="muted">${esc(e.message)}</p><button class="btn primary" data-action="retry">Try again</button></div>`;
  }

  // ---------- shop ----------
  function hashWith(patch, p, resetPage) {
    const q = new URLSearchParams();
    const next = Object.assign({}, p, patch);
    if (patch.category !== undefined) delete next.type;
    if (resetPage !== false) delete next.page;
    for (const k of ['category', 'type', 'gender', 'sort', 'q', 'page']) if (next[k]) q.set(k, next[k]);
    const s = q.toString();
    return '#/' + (s ? '?' + s : '');
  }

  function card(p) {
    const tag = p.stock === 0 ? 'Sold out' : p.stock <= 5 ? `Only ${p.stock} left` : '';
    return `<a class="card" href="#/product/${p.id}" aria-label="${esc(p.name)}, ${inr(p.price)}">
      ${tile(p, '', tag)}
      <div class="card-body">
        <span class="brand">${esc(p.brand)}</span>
        <span class="name">${esc(p.name)}</span>
        <span class="price"><b>${inr(p.price)}</b>${p.mrp > p.price ? `<s>${inr(p.mrp)}</s><span class="off">${p.discountPercent}% off</span>` : ''}</span>
        <span class="meta">Rating ${Number(p.rating).toFixed(1)} out of 5</span>
      </div></a>`;
  }

  async function shopView(seq, p) {
    if (!S.categories) S.categories = await api('/categories', { auth: false });
    const page = Math.max(1, parseInt(p.page, 10) || 1);
    const qs = new URLSearchParams();
    for (const k of ['category', 'type', 'gender', 'sort', 'q']) if (p[k]) qs.set(k, p[k]);
    qs.set('page', page); qs.set('limit', 12);
    const data = await api('/products?' + qs.toString(), { auth: false });
    const pages = Math.max(1, Math.ceil(data.total / data.limit));
    const filtered = ['category', 'type', 'gender', 'q'].some((k) => p[k]);
    const types = p.category && S.categories[p.category] ? S.categories[p.category]
      : Array.from(new Set(Object.values(S.categories).reduce((a, b) => a.concat(b), []))).sort();
    const chip = (key, value, label) => `<a class="chip ${(p[key] || '') === value ? 'on' : ''}" href="${hashWith({ [key]: value }, p)}">${label}</a>`;
    const pretty = (t) => t.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

    const hero = !filtered && page === 1 ? `
      <section class="hero" aria-labelledby="hero-h">
        <div>
          <h1 id="hero-h">Sarees to sneakers, for everyone at home.</h1>
          <p>Clothes, accessories and footwear for men, women and kids, from everyday wear to wedding sets.</p>
          <ul class="perks">
            <li>Free delivery on orders above ${inr(999)}</li>
            <li>Pay by UPI, card or cash on delivery</li>
            <li>Cancel any time before your order ships</li>
          </ul>
        </div>
        <div class="doors">
          <a class="door" href="#/?category=clothing" style="--g1:#f7dccf;--g2:#efb6a0"><span class="door-icon" aria-hidden="true">🥻</span><strong>Clothing</strong><small>Sarees, kurtas, jeans, kids wear</small></a>
          <a class="door" href="#/?category=accessories" style="--g1:#f6e5b8;--g2:#ecc874"><span class="door-icon" aria-hidden="true">⌚</span><strong>Accessories</strong><small>Watches, jewellery, bags</small></a>
          <a class="door" href="#/?category=footwear" style="--g1:#dbe5f8;--g2:#b3c5ee"><span class="door-icon" aria-hidden="true">👟</span><strong>Footwear</strong><small>Sneakers, sandals, heels</small></a>
        </div>
      </section>` : '';

    const title = p.q ? `Results for "${p.q}"` : p.type ? pretty(p.type) : p.category ? pretty(p.category) : p.gender ? ({ men: 'Men', women: 'Women', kids: 'Kids' }[p.gender] || 'Shop') : 'New in the store';
    setTitle(p.q || p.category || '');

    const grid = data.items.length
      ? `<div class="grid">${data.items.map(card).join('')}</div>`
      : `<div class="empty"><h2>Nothing matches those filters</h2><p class="muted">Try a different word or clear the filters.</p><a class="btn primary" href="#/">See everything</a></div>`;

    const pager = pages > 1 ? `<nav class="pager" aria-label="Pages">
      ${page > 1 ? `<a class="btn ghost" href="${hashWith({ page: String(page - 1) }, p, false)}">Previous</a>` : ''}
      <span>Page ${page} of ${pages}</span>
      ${page < pages ? `<a class="btn ghost" href="${hashWith({ page: String(page + 1) }, p, false)}">Next</a>` : ''}</nav>` : '';

    paint(seq, `${hero}
      <div class="section-head"><h2>${esc(title)}</h2></div>
      <div class="toolbar">
        <div class="chips" role="group" aria-label="Show">${chip('gender', '', 'Everyone')}${chip('gender', 'men', 'Men')}${chip('gender', 'women', 'Women')}${chip('gender', 'kids', 'Kids')}</div>
        <div class="filters">
          <select data-filter="type" aria-label="Type"><option value="">All types</option>${types.map((t) => `<option value="${esc(t)}" ${p.type === t ? 'selected' : ''}>${esc(pretty(t))}</option>`).join('')}</select>
          <select data-filter="sort" aria-label="Sort by">
            ${[['', 'Featured'], ['price_asc', 'Price, low to high'], ['price_desc', 'Price, high to low'], ['discount', 'Biggest discount'], ['rating', 'Top rated']]
              .map(([v, l]) => `<option value="${v}" ${(p.sort || '') === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
      </div>
      <p class="result-info">${data.total} ${data.total === 1 ? 'product' : 'products'}</p>
      ${grid}${pager}`);
  }

  // ---------- product ----------
  async function productView(seq, id) {
    const p = await api('/products/' + id, { auth: false });
    let more = [];
    try {
      const r = await api(`/products?category=${encodeURIComponent(p.category)}&type=${encodeURIComponent(p.type)}&limit=5`, { auth: false });
      more = r.items.filter((x) => x.id !== p.id).slice(0, 4);
    } catch (e) { /* related items are optional */ }
    const single = p.sizes.length === 1;
    const maxQty = Math.min(10, Math.max(1, p.stock));
    setTitle(p.name);
    const label = (t) => t.replace(/-/g, ' ');
    paint(seq, `
      <p class="crumbs"><a href="#/">Shop</a> / <a href="#/?category=${esc(p.category)}">${esc(p.category)}</a> / <a href="#/?category=${esc(p.category)}&type=${esc(p.type)}">${esc(label(p.type))}</a></p>
      <article class="product">
        ${gallery(p,p.stock === 0 ? 'Sold out' : p.stock <= 5 ? `Only ${p.stock} left` : '')}
        <div class="product-info">
          <p class="brand">${esc(p.brand)}</p>
          <h1>${esc(p.name)}</h1>
          <p class="rating">Rating ${Number(p.rating).toFixed(1)} out of 5</p>
          <p class="price"><b>${inr(p.price)}</b>${p.mrp > p.price ? `<s>${inr(p.mrp)}</s><span class="off">${p.discountPercent}% off</span>` : ''}</p>
          <p class="muted">Inclusive of all taxes</p>
          <fieldset class="sizes" ${p.stock === 0 ? 'disabled' : ''}><legend class="group-label">${single ? 'Size' : 'Choose a size'}</legend>
            ${p.sizes.map((s) => `<label class="size-opt"><input type="radio" name="size" value="${esc(s)}" ${single ? 'checked' : ''}><span>${esc(s)}</span></label>`).join('')}
          </fieldset>
          <div class="buy-row">
            <select id="qty" aria-label="Quantity" ${p.stock === 0 ? 'disabled' : ''}>${Array.from({ length: maxQty }, (_, i) => `<option>${i + 1}</option>`).join('')}</select>
            <button class="btn primary" data-action="add-to-cart" data-id="${p.id}" ${p.stock === 0 ? 'disabled' : ''}>${p.stock === 0 ? 'Sold out' : 'Add to cart'}</button>
          </div>
          <ul class="facts">
            <li>${esc(p.description)}</li>
            <li>Free delivery above ${inr(999)}, otherwise ${inr(79)}</li>
            <li>Pay by UPI, card or on delivery</li>
            <li>Cancel before it ships for a full refund</li>
          </ul>
        </div>
      </article>
      ${more.length ? `<div class="section-head"><h2>More ${esc(label(p.type))}</h2></div><div class="grid">${more.map(card).join('')}</div>` : ''}`);
  }

  async function addToCart(id, size, qty, btn) {
    await withBusy(btn, 'Adding...', async () => {
      try {
        const c = await api(`/cart/${S.user.id}/items`, { method: 'POST', body: { productId: id, size, quantity: qty } });
        setCartCount(c.summary.itemCount);
        toast('Added to your cart.', '', { href: '#/cart', label: 'View cart' });
      } catch (e) { toast(e.message, 'err'); }
    });
  }

  // ---------- cart ----------
  const loadCart = () => api(`/cart/${S.user.id}`);

  function cartItem(it) {
    const name = it.name || 'This item is no longer available';
    return `<div class="cart-item">
      ${it.name ? tile(it, 'mini') : ''}
      <div class="grow">
        ${it.name ? `<a href="#/product/${it.productId}">${esc(name)}</a><div class="muted">${esc(it.brand)}, size ${esc(it.size)}</div>` : `<strong>${esc(name)}</strong>`}
        ${it.issue ? `<div class="issue">${esc(it.issue)}</div>` : ''}
        <div class="item-actions">
          ${it.name ? `<div class="qty-ctl" role="group" aria-label="Quantity for ${esc(name)}">
            <button data-action="qty" data-id="${it.id}" data-q="${it.quantity - 1}" ${it.quantity <= 1 ? 'disabled' : ''} aria-label="Decrease quantity">&minus;</button>
            <output>${it.quantity}</output>
            <button data-action="qty" data-id="${it.id}" data-q="${it.quantity + 1}" ${it.quantity >= 10 ? 'disabled' : ''} aria-label="Increase quantity">+</button></div>` : ''}
          <button class="link-btn" data-action="remove-item" data-id="${it.id}" style="padding:0;min-height:36px;text-decoration:underline">Remove</button>
        </div>
      </div>
      ${it.name ? `<div class="line-total">${inr(it.lineTotal)}</div>` : ''}
    </div>`;
  }

  function summaryRows(s, coupon) {
    return `<div class="summary-row"><span>Price (${s.itemCount} ${s.itemCount === 1 ? 'item' : 'items'})</span><span>${inr(s.mrpTotal)}</span></div>
      ${s.productDiscount ? `<div class="summary-row"><span>Discount</span><span class="good">&minus;${inr(s.productDiscount)}</span></div>` : ''}
      ${s.couponDiscount ? `<div class="summary-row"><span>Coupon ${esc(coupon)}</span><span class="good">&minus;${inr(s.couponDiscount)}</span></div>` : ''}
      <div class="summary-row"><span>Delivery</span><span>${s.shipping ? inr(s.shipping) : 'Free'}</span></div>
      <div class="summary-row total"><span>Total</span><span>${inr(s.total)}</span></div>`;
  }

  async function cartView(seq) {
    setTitle('Your cart');
    if (!loggedIn()) { paint(seq, loginPrompt('Log in to see your cart')); return; }
    const cart = await loadCart();
    setCartCount(cart.summary.itemCount);
    const s = cart.summary;
    if (!cart.items.length) {
      paint(seq, `<div class="empty"><h1>Your cart is empty</h1><p class="muted">Pick something you like and it will wait for you here.</p><a class="btn primary" href="#/">Start shopping</a></div>`);
      return;
    }
    const saving = s.productDiscount + s.couponDiscount;
    const toFree = s.shipping ? s.freeShippingAbove - s.subtotal : 0;
    paint(seq, `<h1>Your cart</h1>
      <div class="layout-2">
        <section class="panel" aria-label="Items in your cart">${cart.items.map(cartItem).join('')}</section>
        <aside class="panel summary" aria-label="Order summary">
          <h2>Order summary</h2>
          ${summaryRows(s, cart.coupon)}
          ${saving ? `<p class="save">You save ${inr(saving)} on this order.</p>` : ''}
          ${toFree > 0 ? `<p class="muted">Add ${inr(toFree)} more for free delivery.</p>` : ''}
          ${cart.coupon
            ? `<p class="applied">Coupon <strong>${esc(cart.coupon)}</strong> is on. <button class="link-btn" data-action="remove-coupon">Remove</button></p>${s.couponNote ? `<p class="issue">${esc(s.couponNote)}</p>` : ''}`
            : `<form class="coupon" data-form="coupon"><label class="visually-hidden" for="cc">Coupon code</label><input id="cc" name="code" placeholder="Coupon code" autocomplete="off"><button class="btn ghost small" type="submit">Apply</button></form>
               <p class="hint">Try WELCOME10 (10% off) or FESTIVE20 (20% off above ${inr(2999)}).</p>`}
          ${cart.checkoutReady ? '<a class="btn primary block" href="#/checkout" style="margin-top:14px">Go to checkout</a>'
            : '<button class="btn primary block" disabled style="margin-top:14px">Fix the items marked above to continue</button>'}
        </aside>
      </div>`);
  }

  // ---------- checkout ----------
  function addressForm(user) {
    return `<form data-form="address">
      <div class="field-row"><div class="field"><label for="a-name">Full name</label><input id="a-name" name="name" autocomplete="name" value="${esc(user.name === 'Customer' ? '' : user.name)}" required maxlength="80"></div>
        <div class="field"><label for="a-phone">Mobile number</label><input id="a-phone" name="phone" inputmode="numeric" autocomplete="tel-national" maxlength="10" value="${esc(user.phone || '')}" required></div></div>
      <div class="field"><label for="a-l1">House, street</label><input id="a-l1" name="line1" autocomplete="address-line1" required maxlength="120"></div>
      <div class="field"><label for="a-l2">Area, landmark <span class="hint">(optional)</span></label><input id="a-l2" name="line2" autocomplete="address-line2" maxlength="120"></div>
      <div class="field-row"><div class="field"><label for="a-city">City</label><input id="a-city" name="city" autocomplete="address-level2" required maxlength="60"></div>
        <div class="field"><label for="a-state">State</label><input id="a-state" name="state" list="states" autocomplete="address-level1" required maxlength="60"><datalist id="states">${STATES.map((s) => `<option value="${esc(s)}">`).join('')}</datalist></div>
        <div class="field"><label for="a-pin">Pincode</label><input id="a-pin" name="pincode" inputmode="numeric" autocomplete="postal-code" maxlength="6" required></div></div>
      <div class="field"><label for="a-label">Save as</label><select id="a-label" name="label"><option>Home</option><option>Work</option><option>Other</option></select></div>
      <p class="form-error" role="alert"></p>
      <button class="btn primary" type="submit">Save address</button></form>`;
  }

  async function checkoutView(seq) {
    setTitle('Checkout');
    if (!loggedIn()) { paint(seq, loginPrompt('Log in to check out')); return; }
    const [cart, user, methods] = await Promise.all([
      loadCart(), api('/users/' + S.user.id), S.methods ? Promise.resolve(S.methods) : api('/payments/methods', { auth: false }),
    ]);
    S.methods = methods;
    setCartCount(cart.summary.itemCount);
    if (!cart.items.length) { location.hash = '#/cart'; return; }
    if (!cart.checkoutReady) { toast('Some items in your cart need attention first.', 'err'); location.hash = '#/cart'; return; }
    const s = cart.summary;
    const addrs = user.addresses || [];
    const chosen = addrs.find((a) => a.id === S.preferAddr) ? S.preferAddr : (addrs[0] && addrs[0].id);
    S.preferAddr = null;
    const sub = {
      CREDIT_CARD: 'Visa, Mastercard, RuPay, Amex', DEBIT_CARD: 'All major banks', UPI: 'Google Pay, PhonePe, Paytm and more',
      COD: `Pay in cash or by UPI when it arrives. Up to ${inr(50000)}.`,
    };

    paint(seq, `<h1>Checkout</h1>
      <form id="checkout-form" data-form="place-order" novalidate></form>
      <div class="layout-2">
        <div>
          <section class="panel" aria-labelledby="h-addr"><h2 id="h-addr">Delivery address</h2>
            ${addrs.length ? `<div class="choice-list">${addrs.map((a) => `<label class="choice"><input type="radio" form="checkout-form" name="addr" value="${a.id}" ${a.id === chosen ? 'checked' : ''}>
              <span><strong>${esc(a.name)}</strong> <span class="muted">(${esc(a.label)})</span><small>${esc(a.line1)}${a.line2 ? ', ' + esc(a.line2) : ''}, ${esc(a.city)}, ${esc(a.state)} ${esc(a.pincode)}</small><small>Mobile ${esc(a.phone)}</small></span></label>`).join('')}</div>` : '<p class="muted">Add a delivery address to continue.</p>'}
            <details class="add-addr" ${addrs.length ? '' : 'open'}><summary>Add a new address</summary>${addressForm(S.user)}</details>
          </section>
          <section class="panel" aria-labelledby="h-pay"><h2 id="h-pay">Payment</h2>
            <div class="choice-list" role="radiogroup" aria-label="Payment method">
              ${methods.map((m) => {
                const off = m.maxAmount && s.total > m.maxAmount;
                return `<label class="choice ${off ? 'is-off' : ''}"><input type="radio" form="checkout-form" name="pay" value="${esc(m.code)}" ${m.code === 'UPI' && !off ? 'checked' : ''} ${off ? 'disabled' : ''}>
                  <span><strong>${esc(PAY_METHOD[m.code] || m.label)}</strong><small>${off ? 'Not available for orders above ' + inr(m.maxAmount) : esc(sub[m.code] || '')}</small></span></label>`;
              }).join('')}
            </div>
            <div class="pay-panel" data-for="CREDIT_CARD DEBIT_CARD" hidden>
              <div class="field"><label for="c-num">Card number</label><input id="c-num" form="checkout-form" name="cardNumber" inputmode="numeric" autocomplete="cc-number" placeholder="1234 5678 9012 3456" maxlength="23"></div>
              <div class="field"><label for="c-name">Name on card</label><input id="c-name" form="checkout-form" name="cardName" autocomplete="cc-name" maxlength="60"></div>
              <div class="field-row"><div class="field"><label for="c-exp">Expiry</label><input id="c-exp" form="checkout-form" name="exp" inputmode="numeric" autocomplete="cc-exp" placeholder="MM/YY" maxlength="5"></div>
                <div class="field"><label for="c-cvv">CVV</label><input id="c-cvv" form="checkout-form" name="cvv" inputmode="numeric" autocomplete="cc-csc" type="password" maxlength="4"></div></div>
              <p class="hint">Test card: 4111 1111 1111 1111, any future expiry, any 3-digit CVV. A card ending in 0002 is declined.</p>
            </div>
            <div class="pay-panel" data-for="UPI">
              <div class="field"><label for="u-id">UPI ID</label><input id="u-id" form="checkout-form" name="vpa" autocomplete="off" placeholder="name@bank" maxlength="80"></div>
              <p class="hint">Test: any ID like name@okaxis works. An ID starting with "fail" is declined.</p>
            </div>
            <div class="pay-panel" data-for="COD" hidden><p class="muted" style="margin:0">Keep ${inr(s.total)} ready when your order arrives.</p></div>
          </section>
        </div>
        <aside class="panel summary" aria-label="Order summary">
          <h2>Your order</h2>
          <ul class="mini-lines">${cart.items.map((it) => `<li><span>${esc(it.name)} (${esc(it.size)}) &times; ${it.quantity}</span><span>${inr(it.lineTotal)}</span></li>`).join('')}</ul>
          ${summaryRows(s, cart.coupon)}
          <div class="alert" id="checkout-error" role="alert" hidden></div>
          <button class="btn primary block" id="place-btn" type="submit" form="checkout-form" style="margin-top:14px">Pay ${inr(s.total)}</button>
          <p class="hint" style="margin-top:10px">Sample store: no real money is charged.</p>
        </aside>
      </div>`);
    syncPayPanels();
  }

  function syncPayPanels() {
    const sel = $('input[name=pay]:checked');
    $$('.pay-panel').forEach((p) => { p.hidden = !(sel && p.dataset.for.split(' ').indexOf(sel.value) >= 0); });
  }

  function checkoutError(msg, details) {
    const box = $('#checkout-error');
    if (!box) return;
    box.innerHTML = esc(msg) + (details && details.length ? `<ul>${details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '');
    box.hidden = false;
    box.scrollIntoView({ block: 'nearest' });
  }

  async function placeOrder(form) {
    const fd = new FormData(form);
    const addressId = Number(fd.get('addr'));
    const method = fd.get('pay');
    $('#checkout-error').hidden = true;
    if (!addressId) return checkoutError('Choose a delivery address first.');
    if (!method) return checkoutError('Choose how you want to pay.');
    const payment = { method };
    if (method === 'CREDIT_CARD' || method === 'DEBIT_CARD') {
      const exp = String(fd.get('exp') || '').match(/^\s*(\d{1,2})\s*\/\s*(\d{2}|\d{4})\s*$/);
      if (!exp) return checkoutError('Enter the card expiry as MM/YY.');
      payment.details = {
        cardNumber: String(fd.get('cardNumber') || '').replace(/\s/g, ''), expiryMonth: Number(exp[1]), expiryYear: Number(exp[2]),
        cvv: String(fd.get('cvv') || ''), nameOnCard: String(fd.get('cardName') || '').trim(),
      };
    } else if (method === 'UPI') {
      payment.details = { vpa: String(fd.get('vpa') || '').trim() };
    }
    const btn = $('#place-btn');
    await withBusy(btn, method === 'COD' ? 'Placing order...' : 'Processing payment...', async () => {
      try {
        const order = await api('/orders', { method: 'POST', body: { addressId, payment } });
        setCartCount(0);
        location.hash = `#/orders/${order.id}?placed=1`;
      } catch (e) {
        const cvv = $('#c-cvv'); if (cvv) cvv.value = '';
        if (e.status === 402) checkoutError(`Payment failed: ${(e.data && e.data.reason) || 'the payment was declined'}. Your cart is saved. Try another card or payment method.`);
        else if (e.status === 409 && e.data && e.data.items) checkoutError('Some items are no longer available. Update your cart and try again.');
        else checkoutError(e.message, e.data && e.data.details);
      }
    });
  }

  // ---------- orders ----------
  function statusPill(s) { return `<span class="status" data-s="${esc(s)}">${esc(STATUS[s] || s)}</span>`; }

  async function ordersView(seq) {
    setTitle('My orders');
    if (!loggedIn()) { paint(seq, loginPrompt('Log in to see your orders')); return; }
    const orders = await api('/orders');
    if (!orders.length) {
      paint(seq, `<div class="empty"><h1>No orders yet</h1><p class="muted">When you place an order, you can track it here.</p><a class="btn primary" href="#/">Start shopping</a></div>`);
      return;
    }
    paint(seq, `<h1>My orders</h1>${orders.map((o) => `<a class="order-card" href="#/orders/${esc(o.id)}">
      <div class="order-top"><strong>${esc(o.id)}</strong>${statusPill(o.status)}</div>
      <div class="muted">${esc(when(o.createdAt))}</div>
      <p style="margin:8px 0 4px">${o.items.slice(0, 3).map((i) => `${esc(i.name)} (${esc(i.size)}) &times; ${i.quantity}`).join(', ')}${o.items.length > 3 ? ` and ${o.items.length - 3} more` : ''}</p>
      <strong>${inr(o.summary.total)}</strong> <span class="muted">${esc(PAY_METHOD[o.paymentMethod] || o.paymentMethod)}, ${esc(PAY_STATUS[o.paymentStatus] || o.paymentStatus)}</span></a>`).join('')}`);
  }

  async function orderView(seq, id, p) {
    setTitle('Order ' + id);
    if (!loggedIn()) { paint(seq, loginPrompt('Log in to see this order')); return; }
    const o = await api('/orders/' + encodeURIComponent(id));
    const s = o.summary;
    const idx = STEPS.indexOf(o.status);
    const a = o.shipTo || {};
    const placed = p.placed && o.status === 'CONFIRMED';
    paint(seq, `
      ${placed ? `<div class="banner"><h1>Thank you, your order is confirmed</h1><p style="margin:0">Order ${esc(o.id)}. ${o.paymentStatus === 'COD_PENDING' ? `Keep ${inr(s.total)} ready for delivery.` : 'Your payment was received.'}</p></div>`
        : `<p class="crumbs"><a href="#/orders">My orders</a> / ${esc(o.id)}</p>`}
      <div class="order-top"><h1 style="margin:0">Order ${esc(o.id)}</h1>${statusPill(o.status)}</div>
      <p class="muted">Placed ${esc(when(o.createdAt))}</p>
      ${idx >= 0 ? `<ol class="tracker" aria-label="Delivery progress">${STEPS.map((st, i) => `<li class="${i <= idx ? 'done' : ''}">${esc(STATUS[st])}</li>`).join('')}</ol>` : ''}
      <div class="layout-2" style="margin-top:20px">
        <div>
          <section class="panel"><h2>Items</h2>${o.items.map((it) => `<div class="cart-item">${tile(it, 'mini')}<div class="grow"><a href="#/product/${it.productId}">${esc(it.name)}</a><div class="muted">${esc(it.brand)}, size ${esc(it.size)}, quantity ${it.quantity}</div></div><div class="line-total">${inr(it.lineTotal)}</div></div>`).join('')}</section>
          <section class="panel"><h2>Progress</h2><ul class="timeline">${o.timeline.map((t) => `<li><strong>${esc(STATUS[t.status] || t.status)}</strong><br><span class="muted">${esc(when(t.at))}</span></li>`).join('')}</ul></section>
        </div>
        <aside>
          <section class="panel"><h2>Payment</h2><p style="margin:0">${esc(PAY_METHOD[o.paymentMethod] || o.paymentMethod)}<br><span class="muted">${esc(PAY_STATUS[o.paymentStatus] || o.paymentStatus)}</span></p></section>
          <section class="panel"><h2>Delivering to</h2><p style="margin:0">${esc(a.name)}<br>${esc(a.line1)}${a.line2 ? ', ' + esc(a.line2) : ''}<br>${esc(a.city)}, ${esc(a.state)} ${esc(a.pincode)}<br>Mobile ${esc(a.phone)}</p></section>
          <section class="panel"><h2>Amount</h2>${summaryRows(s, o.coupon)}</section>
          ${o.status === 'CONFIRMED' ? `<button class="btn danger block" data-action="cancel-order" data-id="${esc(o.id)}">Cancel order</button>
            <p class="hint" style="margin-top:8px">You can cancel until the order ships.${o.paymentStatus === 'PAID' ? ' Your payment will be refunded.' : ''}</p>` : ''}
        </aside>
      </div>`);
  }

  // ---------- events ----------
  let busyAction = false;

  document.addEventListener('click', async (e) => {
    const menu = $('#acc-menu');
    if (menu && !menu.hidden && !e.target.closest('#account')) { menu.hidden = true; const b = $('#acc-btn'); if (b) b.setAttribute('aria-expanded', 'false'); }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const act = el.dataset.action;
    if (act === 'backdrop' && e.target !== el) return;
    if (act === 'skip') { e.preventDefault(); app.focus(); return; }
    if (busyAction && /^(qty|remove-item|remove-coupon|cancel-order)$/.test(act)) return;

    switch (act) {
      case 'backdrop': case 'close-modal': closeModal(); break;
      case 'open-login': openLogin(el.dataset.then === 'route' ? route : null); break;
      case 'change-number': loginStepPhone(''); break;
      case 'resend': requestOtp(el.dataset.phone, true); break;
      case 'toggle-menu': {
        const m = $('#acc-menu'); m.hidden = !m.hidden; el.setAttribute('aria-expanded', String(!m.hidden)); break;
      }
      case 'logout': logout(false); break;
      case 'retry': route(); break;
      case 'photo': {
        const main = $('#main-photo');
        if (main) main.src = el.dataset.src;
        $$('.thumb').forEach((t) => { const on = t === el; t.classList.toggle('on', on); t.setAttribute('aria-pressed', String(on)); });
        break;
      }
      case 'add-to-cart': {
        const size = ($('input[name=size]:checked') || {}).value;
        if (!size) { toast('Choose a size first.', 'err'); break; }
        const id = Number(el.dataset.id); const qty = Number($('#qty').value) || 1;
        requireLogin(() => addToCart(id, size, qty, el));
        break;
      }
      case 'qty': case 'remove-item': case 'remove-coupon': case 'cancel-order': {
        if (act === 'cancel-order' && !window.confirm('Cancel this order? Online payments are refunded.')) break;
        busyAction = true;
        try {
          if (act === 'qty') await api(`/cart/${S.user.id}/items/${el.dataset.id}`, { method: 'PATCH', body: { quantity: Number(el.dataset.q) } });
          else if (act === 'remove-item') await api(`/cart/${S.user.id}/items/${el.dataset.id}`, { method: 'DELETE' });
          else if (act === 'remove-coupon') await api(`/cart/${S.user.id}/coupon`, { method: 'DELETE' });
          else { await api(`/orders/${encodeURIComponent(el.dataset.id)}/cancel`, { method: 'POST' }); toast('Order cancelled.'); }
        } catch (err) { toast(err.message, 'err'); }
        busyAction = false;
        route();
        break;
      }
      default: break;
    }
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (form.id === 'search-form') {
      e.preventDefault();
      const q = $('#search-input').value.trim();
      location.hash = q ? '#/?q=' + encodeURIComponent(q) : '#/';
      return;
    }
    const kind = form.dataset.form;
    if (!kind) return;
    e.preventDefault();
    if (kind === 'otp-request') {
      const phone = digits(form.phone.value, 10);
      if (!/^[6-9]\d{9}$/.test(phone)) { $('.form-error', form).textContent = 'Enter a valid 10-digit mobile number.'; return; }
      await withBusy($('button[type=submit]', form), 'Sending...', () => requestOtp(phone, false));
    } else if (kind === 'otp-verify') {
      verifyOtp(form);
    } else if (kind === 'coupon') {
      const code = form.code.value.trim();
      if (!code) return;
      try { await api(`/cart/${S.user.id}/coupon`, { method: 'POST', body: { code } }); route(); } catch (err) { toast(err.message, 'err'); }
    } else if (kind === 'address') {
      const err = $('.form-error', form);
      err.textContent = '';
      const body = Object.fromEntries(new FormData(form).entries());
      await withBusy($('button[type=submit]', form), 'Saving...', async () => {
        try {
          const a = await api(`/users/${S.user.id}/addresses`, { method: 'POST', body });
          S.preferAddr = a.id; route();
        } catch (ex) { err.textContent = (ex.data && ex.data.details ? ex.data.details.join('. ') : ex.message); }
      });
    } else if (kind === 'place-order') {
      placeOrder(form);
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.filter) {
      const raw = location.hash.slice(1);
      const qi = raw.indexOf('?');
      const p = Object.fromEntries(new URLSearchParams(qi < 0 ? '' : raw.slice(qi + 1)));
      location.hash = hashWith({ [t.dataset.filter]: t.value }, p);
    } else if (t.name === 'pay') {
      syncPayPanels();
    }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.name === 'cardNumber') t.value = digits(t.value, 19).replace(/(.{4})/g, '$1 ').trim();
    else if (t.name === 'exp') { const d = digits(t.value, 4); t.value = d.length >= 3 ? d.slice(0, 2) + '/' + d.slice(2) : d; }
    else if (t.name === 'cvv') t.value = digits(t.value, 4);
    else if (t.name === 'phone') t.value = digits(t.value, 10);
    else if (t.name === 'pincode') t.value = digits(t.value, 6);
    else if (t.name === 'otp') t.value = digits(t.value, 6);
  });

  // Image load errors do not bubble, so listen in the capture phase. A missing photo falls back to the coloured tile.
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t.tagName === 'IMG' && t.dataset && t.dataset.photo) t.remove();
  }, true);

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  window.addEventListener('hashchange', route);

  // ---------- start ----------
  renderHeader();
  if (loggedIn()) {
    api(`/cart/${S.user.id}`).then((c) => setCartCount(c.summary.itemCount)).catch(() => {});
  }
  route();
})();
