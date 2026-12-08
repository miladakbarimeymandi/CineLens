/* CineLens content script.
 * Applies an SVG filter (sharpen, colour grading, vignette, grain) to <video> elements and shows a small
 * control panel on hover. Everything runs locally in the page. No network requests, no data collection.
 * The only thing stored is the user's own settings (chrome.storage.local, key "cinelens").
 */
(function () {
  'use strict';
  if (window.__cinelensLoaded) return;
  window.__cinelensLoaded = true;

  var Core = window.CineLensCore;
  if (!Core) return;

  var FILTER_ID = 'cinelens-f';
  var STORE_KEY = 'cinelens';
  var MIN_W = 200, MIN_H = 110;

  var state = Core.normalize(null);
  var compare = false;
  var videos = [];
  var svgByRoot = new Map();
  var panelOpen = false;
  var panelVideo = null;

  /* ---------- storage ---------- */
  var hasChrome = false;
  try { hasChrome = !!(chrome && chrome.storage && chrome.storage.local); } catch (e) {}
  var saveTimer = 0;
  var lastSaved = '';

  function loadState(cb) {
    try {
      if (hasChrome) {
        chrome.storage.local.get(STORE_KEY, function (r) { cb(r && r[STORE_KEY]); });
      } else {
        cb(JSON.parse(localStorage.getItem(STORE_KEY) || 'null'));
      }
    } catch (e) { cb(null); }
  }
  function saveState() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      lastSaved = JSON.stringify(state);
      try {
        if (hasChrome) { var o = {}; o[STORE_KEY] = state; chrome.storage.local.set(o); }
        else localStorage.setItem(STORE_KEY, lastSaved);
      } catch (e) {}
    }, 250);
  }
  try {
    if (hasChrome && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(function (ch, area) {
        if (area !== 'local' || !ch[STORE_KEY]) return;
        var next = Core.normalize(ch[STORE_KEY].newValue);
        if (JSON.stringify(next) === JSON.stringify(state)) return;
        state = next;
        refreshAll();
      });
    }
  } catch (e) {}

  /* ---------- filter plumbing ---------- */
  function ensureSvg(root) {
    var svg = svgByRoot.get(root);
    if (svg && svg.isConnected) return svg;
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    var f = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
    f.setAttribute('id', FILTER_ID);
    f.setAttribute('x', '0'); f.setAttribute('y', '0');
    f.setAttribute('width', '1'); f.setAttribute('height', '1');
    f.setAttribute('color-interpolation-filters', 'sRGB');
    svg.appendChild(f);
    var parent = root === document ? (document.documentElement || document.body) : root;
    if (!parent) return null;
    parent.appendChild(svg);
    svgByRoot.set(root, svg);
    f.innerHTML = Core.filterMarkup(Core.compute(state));
    return svg;
  }

  function updateFilters() {
    var markup = Core.filterMarkup(Core.compute(state));
    svgByRoot.forEach(function (svg) {
      var f = svg.firstChild;
      if (f && svg.isConnected) f.innerHTML = markup;
    });
  }

  function isActive() {
    return state.enabled && !compare && !Core.isNeutral(Core.compute(state));
  }

  function setOn(v) {
    var root = v.getRootNode();
    if (!ensureSvg(root)) return;
    var want = 'url(#' + FILTER_ID + ')';
    if (!v.__cl) v.__cl = { val: v.style.getPropertyValue('filter'), pri: v.style.getPropertyPriority('filter') };
    if (v.style.getPropertyValue('filter') !== want) v.style.setProperty('filter', want, 'important');
  }
  function setOff(v) {
    if (!v.__cl) return;
    var o = v.__cl;
    v.__cl = null;
    if (o.val && o.val.indexOf(FILTER_ID) === -1) v.style.setProperty('filter', o.val, o.pri);
    else v.style.removeProperty('filter');
  }

  var applyQueued = false;
  function applyAll() {
    if (applyQueued) return;
    applyQueued = true;
    requestAnimationFrame(function () {
      applyQueued = false;
      updateFilters();
      var on = isActive();
      for (var i = 0; i < videos.length; i++) on ? setOn(videos[i]) : setOff(videos[i]);
    });
  }

  /* ---------- finding videos (light DOM and open shadow roots) ---------- */
  function collect(root, out, depth) {
    if (depth > 6) return;
    var vs = root.querySelectorAll('video');
    for (var i = 0; i < vs.length; i++) out.push(vs[i]);
    var all = root.querySelectorAll('*');
    for (var j = 0; j < all.length; j++) {
      var sr = all[j].shadowRoot;
      if (sr) collect(sr, out, depth + 1);
    }
  }
  var scanTimer = 0;
  function scan() {
    clearTimeout(scanTimer);
    scanTimer = 0;
    var found = [];
    collect(document, found, 0);
    var on = isActive();
    for (var i = videos.length - 1; i >= 0; i--) {
      if (!videos[i].isConnected) { videos.splice(i, 1); }
    }
    found.forEach(function (v) {
      if (videos.indexOf(v) === -1) videos.push(v);
    });
    videos.forEach(function (v) { on ? setOn(v) : setOff(v); });
  }
  function scheduleScan() { if (!scanTimer) scanTimer = setTimeout(scan, 160); }

  /* ---------- UI ---------- */
  var host, shadow, chip, panel, ui = null;
  var px = -1, py = -1, lastMove = 0;

  var CSS = '' +
    ':host{all:initial}' +
    '*{box-sizing:border-box;margin:0;padding:0}' +
    '.layer{position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Inter,Roboto,Helvetica,Arial,sans-serif;color:#f4f5f8;-webkit-font-smoothing:antialiased}' +
    'button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}' +
    '.chip{position:fixed;width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;' +
      'background:rgba(20,20,28,.62);backdrop-filter:blur(14px) saturate(1.5);-webkit-backdrop-filter:blur(14px) saturate(1.5);' +
      'border:1px solid rgba(255,255,255,.14);box-shadow:0 6px 20px rgba(0,0,0,.28);opacity:0;transform:scale(.9);pointer-events:none;' +
      'transition:opacity .22s ease,transform .22s ease,background .2s}' +
    '.chip.show{opacity:1;transform:scale(1);pointer-events:auto}' +
    '.chip:hover{background:rgba(32,32,44,.78)}' +
    '.chip svg{width:22px;height:22px}' +
    '.chip .dot{position:absolute;right:3px;top:3px;width:8px;height:8px;border-radius:50%;background:linear-gradient(135deg,#2dd4bf,#fb923c);box-shadow:0 0 0 2px rgba(20,20,28,.9);display:none}' +
    '.chip.on .dot{display:block}' +
    '.panel{position:fixed;width:300px;max-height:520px;overflow:auto;border-radius:20px;padding:14px 14px 12px;' +
      'background:rgba(22,22,30,.84);backdrop-filter:blur(22px) saturate(1.5);-webkit-backdrop-filter:blur(22px) saturate(1.5);' +
      'border:1px solid rgba(255,255,255,.1);box-shadow:0 18px 50px rgba(0,0,0,.45);opacity:0;transform:translateY(-6px) scale(.98);' +
      'transform-origin:top right;pointer-events:none;transition:opacity .2s ease,transform .2s ease;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.2) transparent}' +
    '.panel.show{opacity:1;transform:none;pointer-events:auto}' +
    '.hd{display:flex;align-items:center;gap:9px;margin-bottom:12px}' +
    '.logo{width:26px;height:26px;flex:none;display:block}' +
    '.ttl{font-weight:650;font-size:14px;letter-spacing:.01em;flex:1}' +
    '.ttl small{display:block;font-weight:500;font-size:10.5px;color:rgba(255,255,255,.5);letter-spacing:.02em;margin-top:1px}' +
    '.sw{position:relative;width:38px;height:22px;border-radius:11px;background:rgba(255,255,255,.16);transition:background .2s;flex:none}' +
    '.sw::after{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.35);transition:transform .2s}' +
    '.sw.on{background:linear-gradient(135deg,#2dd4bf,#fb923c)}' +
    '.sw.on::after{transform:translateX(16px)}' +
    '.lab{font-size:10.5px;font-weight:600;letter-spacing:.09em;text-transform:uppercase;color:rgba(255,255,255,.45);margin:2px 0 8px}' +
    '.looks{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 8px;margin:0 -2px 6px;scrollbar-width:none}' +
    '.looks::-webkit-scrollbar{display:none}' +
    '.look{flex:none;width:58px;text-align:center}' +
    '.look i{display:block;width:58px;height:44px;border-radius:13px;margin-bottom:5px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);transition:transform .18s ease,box-shadow .18s ease}' +
    '.look:hover i{transform:translateY(-1px)}' +
    '.look span{font-size:10.5px;color:rgba(255,255,255,.62);white-space:nowrap}' +
    '.look.act i{box-shadow:0 0 0 2px #fff,0 0 0 4px rgba(255,255,255,.18)}' +
    '.look.act span{color:#fff;font-weight:600}' +
    '.row{display:grid;grid-template-columns:78px 1fr 30px;align-items:center;gap:8px;height:26px}' +
    '.row label{font-size:12px;color:rgba(255,255,255,.78)}' +
    '.row output{font-size:11px;color:rgba(255,255,255,.5);text-align:right;font-variant-numeric:tabular-nums}' +
    'input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:18px;background:transparent;cursor:pointer;margin:0}' +
    'input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(90deg,#fff var(--p,0%),rgba(255,255,255,.2) var(--p,0%))}' +
    'input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;margin-top:-5px;border-radius:50%;background:#fff;box-shadow:0 1px 5px rgba(0,0,0,.45)}' +
    'input[type=range]:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 3px rgba(45,212,191,.55)}' +
    '.sep{height:1px;background:rgba(255,255,255,.08);margin:8px 0 10px}' +
    '.ft{display:flex;align-items:center;justify-content:space-between;margin-top:12px;gap:8px}' +
    '.btn{height:30px;padding:0 12px;border-radius:15px;font-size:12px;font-weight:550;background:rgba(255,255,255,.1);transition:background .18s}' +
    '.btn:hover{background:rgba(255,255,255,.17)}' +
    '.btn.cmp{background:linear-gradient(135deg,rgba(45,212,191,.28),rgba(251,146,60,.28))}' +
    '.btn.cmp.hold{background:linear-gradient(135deg,#2dd4bf,#fb923c);color:#10131a}' +
    '.hint{font-size:10.5px;color:rgba(255,255,255,.38);text-align:center;margin-top:9px}' +
    '.cv{position:fixed;pointer-events:none;display:none}' +
    '.sl{position:fixed;width:28px;margin-left:-14px;display:none;cursor:ew-resize;touch-action:none;z-index:2}' +
    '.sl::before{content:"";position:absolute;left:13px;top:0;bottom:0;width:2px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.25),0 0 14px rgba(0,0,0,.4)}' +
    '.sl i{position:absolute;left:-3px;top:50%;width:34px;height:34px;margin-top:-17px;border-radius:50%;background:rgba(20,20,28,.78);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:2px solid #fff;box-shadow:0 4px 16px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;font-style:normal;font-size:13px;letter-spacing:-1px}' +
    '.tag{position:fixed;display:none;padding:4px 10px;border-radius:999px;background:rgba(20,20,28,.66);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);font-size:11px;font-weight:650;letter-spacing:.04em;pointer-events:none}' +
    '.btn.on{background:linear-gradient(135deg,#2dd4bf,#fb923c);color:#10131a}' +
    'button:focus-visible{outline:2px solid rgba(45,212,191,.75);outline-offset:2px}';

  var LENS_SVG = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="10.5" fill="none" stroke="#fff" stroke-width="2.2"/>' +
    '<defs><linearGradient id="cl-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2dd4bf"/><stop offset="1" stop-color="#fb923c"/></linearGradient></defs>' +
    '<circle cx="16" cy="16" r="7.2" fill="url(#cl-g)"/><circle cx="13.2" cy="13.2" r="2" fill="#fff" fill-opacity=".8"/></svg>';

  var LOGO_SVG = '<svg viewBox="0 0 48 48" width="26" height="26" aria-hidden="true"><defs><linearGradient id="cl-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e2a4a"/><stop offset="1" stop-color="#0f766e"/></linearGradient>' +
    '<linearGradient id="cl-ln" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2dd4bf"/><stop offset="1" stop-color="#fb923c"/></linearGradient></defs>' +
    '<rect width="48" height="48" rx="12" fill="url(#cl-bg)"/><circle cx="24" cy="24" r="12.5" fill="none" stroke="#fff" stroke-width="3"/><circle cx="24" cy="24" r="8.2" fill="url(#cl-ln)"/><circle cx="20.6" cy="20.6" r="2.4" fill="#fff" fill-opacity=".85"/></svg>';

  var SLIDERS = [
    { k: 'sharpen', l: 'Sharpen', min: 0, max: 100 },
    { k: 'contrast', l: 'Contrast', min: -50, max: 50 },
    { k: 'brightness', l: 'Brightness', min: -50, max: 50 },
    { k: 'saturation', l: 'Saturation', min: -50, max: 50 },
    { k: 'warmth', l: 'Warmth', min: -50, max: 50 },
    { k: 'vignette', l: 'Vignette', min: 0, max: 100 },
    { k: 'grain', l: 'Film grain', min: 0, max: 100 }
  ];

  function pct(v, min, max) { return ((v - min) / (max - min) * 100).toFixed(1) + '%'; }

  function buildUI() {
    host = document.createElement('div');
    host.id = 'cinelens-host';
    host.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647';
    shadow = host.attachShadow({ mode: 'open' });
    var looksHtml = Core.LOOKS.map(function (l) {
      return '<button class="look" data-look="' + l.id + '" title="' + l.name + '"><i style="background:' + l.sw + '"></i><span>' + l.name + '</span></button>';
    }).join('');
    var slidersHtml = SLIDERS.map(function (s) {
      return '<div class="row"><label for="s-' + s.k + '">' + s.l + '</label><input type="range" id="s-' + s.k + '" data-k="' + s.k + '" min="' + s.min + '" max="' + s.max + '" step="1"><output></output></div>';
    }).join('');
    shadow.innerHTML = '<style>' + CSS + '</style><div class="layer">' +
      '<canvas class="cv"></canvas><div class="tag" id="tb">BEFORE</div><div class="tag" id="ta">AFTER</div><div class="sl" id="sl"><i>&#9664;&#9654;</i></div><button class="chip" aria-label="CineLens video enhancer" title="CineLens (Alt+C to toggle)">' + LENS_SVG + '<span class="dot"></span></button>' +
      '<div class="panel" role="dialog" aria-label="CineLens">' +
        '<div class="hd"><span class="logo">' + LOGO_SVG + '</span><div class="ttl">CineLens<small>Sharpen &amp; cinematic looks</small></div>' +
        '<button class="sw" id="pw" role="switch" aria-label="Enable CineLens"></button></div>' +
        '<div class="lab">Looks</div><div class="looks">' + looksHtml + '</div>' +
        '<div class="row"><label for="s-int">Intensity</label><input type="range" id="s-int" min="0" max="150" step="1"><output id="o-int"></output></div>' +
        '<div class="sep"></div><div class="lab">Adjust</div>' + slidersHtml +
        '<div class="ft"><button class="btn" id="rs">Reset</button><button class="btn" id="spl">Before / After line</button><button class="btn cmp" id="cmp">Hold</button></div>' +
        '<div class="hint">Esc to close &middot; Alt+C turns CineLens on or off</div>' +
      '</div></div>';
    chip = shadow.querySelector('.chip');
    panel = shadow.querySelector('.panel');
    ui = {
      pw: shadow.getElementById('pw'),
      int: shadow.getElementById('s-int'),
      oint: shadow.getElementById('o-int'),
      looks: shadow.querySelectorAll('.look'),
      sliders: shadow.querySelectorAll('input[data-k]'),
      cmp: shadow.getElementById('cmp'),
      rs: shadow.getElementById('rs'),
      spl: shadow.getElementById('spl'),
      cv: shadow.querySelector('.cv'),
      sl: shadow.getElementById('sl'),
      tb: shadow.getElementById('tb'),
      ta: shadow.getElementById('ta')
    };

    // keep page handlers (hotkeys, clicks, wheel) away from our UI
    ['keydown', 'keyup', 'keypress', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel', 'contextmenu', 'touchstart']
      .forEach(function (t) { host.addEventListener(t, function (e) { e.stopPropagation(); }); });

    chip.addEventListener('click', function () { togglePanel(); });
    ui.pw.addEventListener('click', function () { state.enabled = !state.enabled; changed(); });
    ui.looks.forEach(function (b) {
      b.addEventListener('click', function () {
        state.look = b.getAttribute('data-look');
        if (state.look !== 'original' && !state.enabled) state.enabled = true;
        changed();
      });
    });
    ui.int.addEventListener('input', function () { state.intensity = +ui.int.value; changed(); });
    ui.sliders.forEach(function (el) {
      el.addEventListener('input', function () { state[el.getAttribute('data-k')] = +el.value; changed(); });
      el.addEventListener('dblclick', function () { state[el.getAttribute('data-k')] = 0; changed(); });
    });
    ui.rs.addEventListener('click', function () {
      state.intensity = 100;
      SLIDERS.forEach(function (s) { state[s.k] = 0; });
      changed();
    });
    ui.spl.addEventListener('click', function () { state.split = !state.split; changed(); });
    var drag = false;
    ui.sl.addEventListener('pointerdown', function (e) { drag = true; ui.sl.setPointerCapture(e.pointerId); e.preventDefault(); });
    ui.sl.addEventListener('pointermove', function (e) {
      if (!drag || !splitVideo) return;
      var r = splitVideo.getBoundingClientRect();
      state.splitPos = Math.max(2, Math.min(98, (e.clientX - r.left) / r.width * 100));
    });
    function endDrag() { if (drag) { drag = false; saveState(); } }
    ui.sl.addEventListener('pointerup', endDrag);
    ui.sl.addEventListener('pointercancel', endDrag);
    function cmpOn(e) { e.preventDefault(); compare = true; ui.cmp.classList.add('hold'); applyAll(); }
    function cmpOff() { if (!compare) return; compare = false; ui.cmp.classList.remove('hold'); applyAll(); }
    ui.cmp.addEventListener('pointerdown', cmpOn);
    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(function (t) { ui.cmp.addEventListener(t, cmpOff); });
    ui.cmp.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!compare) cmpOn(e); } });
    ui.cmp.addEventListener('keyup', cmpOff);

    mountHost();
    renderUI();
  }

  function mountHost() {
    var fs = document.fullscreenElement;
    if (fs && fs.tagName === 'VIDEO') { if (host.isConnected) host.remove(); return; }
    var parent = fs || document.documentElement;
    if (parent && host.parentNode !== parent) parent.appendChild(host);
  }

  function renderUI() {
    if (!ui) return;
    ui.pw.classList.toggle('on', state.enabled);
    ui.pw.setAttribute('aria-checked', String(state.enabled));
    ui.int.value = state.intensity;
    ui.int.style.setProperty('--p', pct(state.intensity, 0, 150));
    ui.oint.textContent = state.intensity + '%';
    ui.looks.forEach(function (b) { b.classList.toggle('act', b.getAttribute('data-look') === state.look); });
    ui.sliders.forEach(function (el) {
      var k = el.getAttribute('data-k');
      el.value = state[k];
      el.style.setProperty('--p', pct(state[k], +el.min, +el.max));
      el.parentNode.querySelector('output').textContent = state[k] > 0 && +el.min < 0 ? '+' + state[k] : String(state[k]);
    });
    panel.style.opacity = state.enabled ? '' : '';
    ui.spl.classList.toggle('on', state.split);
    chip.classList.toggle('on', state.enabled && isActive());
  }

  function changed() { renderUI(); applyAll(); saveState(); }
  function refreshAll() { renderUI(); applyAll(); }

  function togglePanel(force) {
    var open = typeof force === 'boolean' ? force : !panelOpen;
    if (open && !activeVideo) return;
    panelOpen = open;
    panelVideo = open ? activeVideo : null;
    panel.classList.toggle('show', open);
  }

  /* ---------- hover tracking and layout ---------- */
  var activeVideo = null;

  function visibleRect(v) {
    var r = v.getBoundingClientRect();
    var l = Math.max(r.left, 0), t = Math.max(r.top, 0);
    var rt = Math.min(r.right, window.innerWidth), b = Math.min(r.bottom, window.innerHeight);
    if (rt - l < MIN_W || b - t < MIN_H) return null;
    return { left: l, top: t, right: rt, bottom: b, w: rt - l, h: b - t };
  }

  function pickVideo() {
    var best = null, bestArea = Infinity;
    for (var i = 0; i < videos.length; i++) {
      var v = videos[i];
      if (!v.isConnected) continue;
      var r = visibleRect(v);
      if (!r) continue;
      if (px >= r.left && px <= r.right && py >= r.top && py <= r.bottom) {
        var a = r.w * r.h;
        if (a <= bestArea) { best = v; bestArea = a; }
      }
    }
    return best;
  }

  function frame() {
    requestAnimationFrame(frame);
    if (!ui || document.hidden) return;
    mountHost();
    renderSplit();
    var hovered = pickVideo();
    var now = Date.now();
    var idle = now - lastMove > 2400;

    if (hovered) activeVideo = hovered;
    else if (!panelOpen) activeVideo = null;

    var target = panelOpen ? panelVideo : activeVideo;
    var r = target && target.isConnected ? visibleRect(target) : null;

    if (panelOpen && !r) { togglePanel(false); }

    var showChip = state.showButton && r && (panelOpen || (hovered && !idle) || chipHover);
    chip.classList.toggle('show', !!showChip);

    if (r) {
      var cx = r.right - 12 - 38, cy = r.top + 12;
      chip.style.left = cx + 'px';
      chip.style.top = cy + 'px';
      if (panelOpen) {
        var pw = Math.min(300, r.w - 16);
        var pl = Math.max(r.left + 8, r.right - 12 - pw);
        var pt = cy + 46;
        var avail = r.bottom - pt - 10;
        if (avail < 240) { pt = r.top + 8; avail = r.h - 16; }
        panel.style.width = pw + 'px';
        panel.style.left = pl + 'px';
        panel.style.top = pt + 'px';
        panel.style.maxHeight = Math.max(160, Math.min(560, avail)) + 'px';
      }
    }
  }

  var splitVideo = null;
  var ctx2d = null;

  function renderSplit() {
    var show = state.split && state.enabled && isActive();
    if (!show) { ui.cv.style.display = ui.sl.style.display = ui.tb.style.display = ui.ta.style.display = 'none'; return; }
    var v = null;
    if (activeVideo && activeVideo.isConnected) v = activeVideo;
    else if (splitVideo && splitVideo.isConnected && visibleRect(splitVideo)) v = splitVideo;
    else {
      var best = 0;
      for (var i = 0; i < videos.length; i++) {
        var rr = visibleRect(videos[i]);
        if (rr && rr.w * rr.h > best) { best = rr.w * rr.h; v = videos[i]; }
      }
    }
    splitVideo = v;
    var vr = v && visibleRect(v);
    if (!vr) { ui.cv.style.display = ui.sl.style.display = ui.tb.style.display = ui.ta.style.display = 'none'; return; }
    var full = v.getBoundingClientRect();
    var pos = state.splitPos / 100;
    var cv = ui.cv;
    var W = Math.max(2, Math.round(full.width)), H = Math.max(2, Math.round(full.height));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; ctx2d = null; }
    cv.style.display = 'block';
    cv.style.left = full.left + 'px'; cv.style.top = full.top + 'px';
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    cv.style.clipPath = 'inset(0 ' + ((1 - pos) * 100).toFixed(2) + '% 0 0)';
    ctx2d = ctx2d || cv.getContext('2d');
    var vw = v.videoWidth, vh = v.videoHeight;
    if (vw && vh && v.readyState >= 2) {
      var sc = Math.min(W / vw, H / vh), dw = vw * sc, dh = vh * sc;
      ctx2d.fillStyle = '#000'; ctx2d.fillRect(0, 0, W, H);
      try { ctx2d.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh); } catch (e) {}
    }
    var x = full.left + pos * full.width;
    ui.sl.style.display = 'block';
    ui.sl.style.left = x + 'px';
    ui.sl.style.top = vr.top + 'px';
    ui.sl.style.height = vr.h + 'px';
    ui.tb.style.display = ui.ta.style.display = 'block';
    ui.tb.style.left = Math.max(vr.left + 10, Math.min(x - 70, vr.right - 70)) + 'px';
    ui.tb.style.top = (vr.top + 12) + 'px';
    ui.ta.style.left = Math.min(vr.right - 66, Math.max(x + 12, vr.left + 12)) + 'px';
    ui.ta.style.top = (vr.top + 12) + 'px';
  }

  var chipHover = false;

  function init() {
    buildUI();
    chip.addEventListener('pointerenter', function () { chipHover = true; lastMove = Date.now(); });
    chip.addEventListener('pointerleave', function () { chipHover = false; });

    document.addEventListener('pointermove', function (e) { px = e.clientX; py = e.clientY; lastMove = Date.now(); }, { capture: true, passive: true });
    document.addEventListener('pointerdown', function (e) {
      if (!panelOpen) return;
      var path = e.composedPath ? e.composedPath() : [];
      if (path.indexOf(host) === -1) togglePanel(false);
    }, true);
    document.addEventListener('keydown', function (e) {
      var t = e.target, tag = t && t.tagName;
      var typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable);
      if (e.key === 'Escape' && panelOpen) { togglePanel(false); return; }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyC' && !typing && videos.length) {
        e.preventDefault();
        state.enabled = !state.enabled;
        changed();
      }
    }, true);
    document.addEventListener('fullscreenchange', mountHost);
    window.addEventListener('blur', function () { if (compare) { compare = false; ui.cmp.classList.remove('hold'); applyAll(); } });

    var mo = new MutationObserver(scheduleScan);
    mo.observe(document.documentElement, { childList: true, subtree: true });
    setInterval(scan, 1500);
    scan();
    requestAnimationFrame(frame);
  }

  function start() {
    loadState(function (saved) {
      state = Core.normalize(saved);
      lastSaved = JSON.stringify(state);
      init();
      applyAll();
    });
  }

  if (document.documentElement) start();
  else document.addEventListener('DOMContentLoaded', start);

  // test hook (harmless in production): lets a test page read the current state
  window.__cinelensDebug = function () { return { state: state, videos: videos.length, panelOpen: panelOpen }; };
})();
