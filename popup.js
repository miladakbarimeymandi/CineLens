(function () {
  'use strict';
  var Core = window.CineLensCore, KEY = 'cinelens';
  var state = Core.normalize(null);
  var SL = [
    ['sharpen', 'Sharpen', 0, 100], ['contrast', 'Contrast', -50, 50], ['brightness', 'Brightness', -50, 50],
    ['saturation', 'Saturation', -50, 50], ['warmth', 'Warmth', -50, 50], ['vignette', 'Vignette', 0, 100], ['grain', 'Film grain', 0, 100]
  ];
  var $ = function (id) { return document.getElementById(id); };
  var looksEl = $('looks'), slEl = $('sliders');

  Core.LOOKS.forEach(function (l) {
    var b = document.createElement('button');
    b.className = 'look'; b.setAttribute('data-look', l.id); b.title = l.name;
    b.innerHTML = '<i style="background:' + l.sw + '"></i><span>' + l.name + '</span>';
    b.onclick = function () { state.look = l.id; if (l.id !== 'original') state.enabled = true; save(); };
    looksEl.appendChild(b);
  });
  SL.forEach(function (s) {
    var d = document.createElement('div');
    d.className = 'row';
    d.innerHTML = '<label for="s-' + s[0] + '">' + s[1] + '</label><input type="range" id="s-' + s[0] + '" data-k="' + s[0] + '" min="' + s[2] + '" max="' + s[3] + '" step="1"><output></output>';
    var inp = d.querySelector('input');
    inp.oninput = function () { state[s[0]] = +inp.value; save(); };
    inp.ondblclick = function () { state[s[0]] = 0; save(); };
    slEl.appendChild(d);
  });
  $('pw').onclick = function () { state.enabled = !state.enabled; save(); };
  $('s-int').oninput = function () { state.intensity = +this.value; save(); };
  $('split').onchange = function () { state.split = this.checked; save(); };
  $('btn').onchange = function () { state.showButton = this.checked; save(); };
  $('rs').onclick = function () { state.intensity = 100; SL.forEach(function (s) { state[s[0]] = 0; }); save(); };

  function pct(v, a, b) { return ((v - a) / (b - a) * 100).toFixed(1) + '%'; }
  function render() {
    $('pw').classList.toggle('on', state.enabled);
    $('pw').setAttribute('aria-checked', String(state.enabled));
    $('s-int').value = state.intensity;
    $('s-int').style.setProperty('--p', pct(state.intensity, 0, 150));
    $('o-int').textContent = state.intensity + '%';
    $('btn').checked = state.showButton;
    $('split').checked = state.split;
    Array.prototype.forEach.call(looksEl.children, function (b) { b.classList.toggle('act', b.getAttribute('data-look') === state.look); });
    Array.prototype.forEach.call(slEl.querySelectorAll('input'), function (el) {
      var k = el.getAttribute('data-k');
      el.value = state[k];
      el.style.setProperty('--p', pct(state[k], +el.min, +el.max));
      el.parentNode.querySelector('output').textContent = state[k] > 0 && +el.min < 0 ? '+' + state[k] : String(state[k]);
    });
  }
  function save() {
    render();
    var o = {}; o[KEY] = state;
    chrome.storage.local.set(o);
  }
  var STORE = 'https://chromewebstore.google.com/detail/ehlfkdfgeliddhfagokobkgpcjaekneo';
  $('fb').href = STORE + '/support';
  $('rate').href = STORE + '/reviews';
  chrome.storage.local.get('cinelensWhatsNew', function (r) {
    if (r && r.cinelensWhatsNew) {
      $('news').hidden = false; $('news').href = STORE;
      $('news').textContent = 'CineLens was updated to v' + r.cinelensWhatsNew + '. See what\u2019s new \u203A';
      chrome.storage.local.remove('cinelensWhatsNew');
      try { chrome.action.setBadgeText({ text: '' }); } catch (e) {}
    }
  });
  chrome.storage.local.get(KEY, function (r) { state = Core.normalize(r && r[KEY]); render(); });
})();
