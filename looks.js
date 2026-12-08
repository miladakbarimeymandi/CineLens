/* CineLens: shared look definitions and filter maths. No network, no data collection. */
(function (g) {
  'use strict';

  // p = look parameters at 100% intensity. Neutral values: contrast 1, sat 1, everything else 0.
  // sh / hi = RGB shift added to shadows / highlights.
  var LOOKS = [
    { id: 'original', name: 'Original', sw: 'linear-gradient(135deg,#8b93a3,#5b6272)', p: {} },
    { id: 'lucid', name: 'Lucid', sw: 'linear-gradient(135deg,#7dd3fc,#e0f2fe)',
      p: { sharpen: 0.4, contrast: 1.06, sat: 1.08, bright: 0.01 } },
    { id: 'cinematic', name: 'Cinematic', sw: 'linear-gradient(135deg,#14b8a6,#fb923c)',
      p: { sharpen: 0.15, contrast: 1.14, sat: 1.06, fade: 0.03, vig: 0.28,
           sh: [-0.05, 0.012, 0.055], hi: [0.06, 0.012, -0.06] } },
    { id: 'warm', name: 'Warm Film', sw: 'linear-gradient(135deg,#fbbf24,#f97316)',
      p: { contrast: 1.06, sat: 0.96, warm: 0.55, fade: 0.05, vig: 0.18, grain: 0.18,
           hi: [0.03, 0.01, -0.03] } },
    { id: 'vivid', name: 'Vivid', sw: 'linear-gradient(135deg,#f43f5e,#a855f7)',
      p: { sharpen: 0.25, contrast: 1.1, sat: 1.38, bright: 0.01 } },
    { id: 'moon', name: 'Cool Moon', sw: 'linear-gradient(135deg,#6366f1,#22d3ee)',
      p: { contrast: 1.1, sat: 0.9, warm: -0.55, bright: -0.01, vig: 0.22,
           sh: [-0.03, 0.0, 0.05] } },
    { id: 'vintage', name: 'Vintage', sw: 'linear-gradient(135deg,#d6a77a,#8a6f52)',
      p: { contrast: 0.96, sat: 0.78, warm: 0.4, fade: 0.12, vig: 0.3, grain: 0.35,
           sh: [0.02, 0.0, 0.03] } },
    { id: 'noir', name: 'Noir', sw: 'linear-gradient(135deg,#e5e7eb,#111827)',
      p: { sharpen: 0.2, contrast: 1.28, sat: 0.0, bright: -0.02, vig: 0.38, grain: 0.15 } }
  ];

  var DEFAULTS = {
    enabled: true,
    showButton: true,
    split: false,
    splitPos: 50,
    look: 'lucid',
    intensity: 100,
    sharpen: 0, contrast: 0, brightness: 0, saturation: 0, warmth: 0, vignette: 0, grain: 0
  };

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }

  function findLook(id) {
    for (var i = 0; i < LOOKS.length; i++) if (LOOKS[i].id === id) return LOOKS[i];
    return LOOKS[0];
  }

  function normalize(s) {
    var o = {};
    for (var k in DEFAULTS) o[k] = DEFAULTS[k];
    if (s && typeof s === 'object') {
      for (var k2 in DEFAULTS) {
        if (typeof DEFAULTS[k2] === 'boolean') { if (typeof s[k2] === 'boolean') o[k2] = s[k2]; }
        else if (typeof DEFAULTS[k2] === 'string') { if (typeof s[k2] === 'string') o[k2] = s[k2]; }
        else o[k2] = num(s[k2], DEFAULTS[k2]);
      }
    }
    o.intensity = clamp(o.intensity, 0, 150);
    o.sharpen = clamp(o.sharpen, 0, 100);
    ['contrast', 'brightness', 'saturation', 'warmth'].forEach(function (k) { o[k] = clamp(o[k], -50, 50); });
    o.vignette = clamp(o.vignette, 0, 100);
    o.grain = clamp(o.grain, 0, 100);
    o.splitPos = clamp(o.splitPos, 2, 98);
    if (findLook(o.look).id !== o.look) o.look = 'original';
    return o;
  }

  // Combine the chosen look (scaled by intensity) with the manual adjustments.
  function compute(s) {
    var L = findLook(s.look).p;
    var t = s.intensity / 100;
    var sh = L.sh || [0, 0, 0], hi = L.hi || [0, 0, 0];
    return {
      sharpen: clamp((L.sharpen || 0) * t + s.sharpen / 100, 0, 1),
      contrast: lerp(1, num(L.contrast, 1), t) * (1 + s.contrast / 100),
      bright: (L.bright || 0) * t + s.brightness / 200,
      sat: lerp(1, num(L.sat, 1), t) * (1 + s.saturation / 100),
      warm: (L.warm || 0) * t + s.warmth / 100,
      fade: clamp((L.fade || 0) * t, 0, 0.4),
      vig: clamp((L.vig || 0) * t + s.vignette / 100, 0, 1),
      grain: clamp((L.grain || 0) * t + s.grain / 100, 0, 1),
      sh: [sh[0] * t, sh[1] * t, sh[2] * t],
      hi: [hi[0] * t, hi[1] * t, hi[2] * t]
    };
  }

  function isNeutral(c) {
    return c.sharpen < 0.005 && Math.abs(c.contrast - 1) < 0.005 && Math.abs(c.bright) < 0.003 &&
      Math.abs(c.sat - 1) < 0.005 && Math.abs(c.warm) < 0.01 && c.fade < 0.003 && c.vig < 0.01 &&
      c.grain < 0.01 && Math.abs(c.sh[0]) + Math.abs(c.sh[1]) + Math.abs(c.sh[2]) +
      Math.abs(c.hi[0]) + Math.abs(c.hi[1]) + Math.abs(c.hi[2]) < 0.005;
  }

  // 17-point transfer curve for one colour channel.
  function curve(c, ch) {
    var pts = [];
    var temp = ch === 0 ? c.warm * 0.07 : ch === 2 ? -c.warm * 0.07 : c.warm * 0.008;
    for (var i = 0; i <= 16; i++) {
      var x = i / 16;
      var y = (x - 0.5) * c.contrast + 0.5 + c.bright;
      y += c.sh[ch] * Math.pow(1 - x, 2) + c.hi[ch] * Math.pow(x, 2) + temp;
      y = c.fade + y * (1 - c.fade);
      pts.push(clamp(y, 0, 1).toFixed(4));
    }
    return pts.join(' ');
  }

  function vignetteUri(strength) {
    var edge = Math.round(255 * (1 - 0.85 * strength));
    var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256' viewBox='0 0 256 256' preserveAspectRatio='none'>" +
      "<defs><radialGradient id='g' cx='50%' cy='50%' r='72%'><stop offset='0.5' stop-color='#fff'/>" +
      "<stop offset='1' stop-color='rgb(" + edge + "," + edge + "," + edge + ")'/></radialGradient></defs>" +
      "<rect width='256' height='256' fill='url(#g)'/></svg>";
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  // Inner markup of <filter>. The chain: sharpen, saturation, tone curves, vignette, grain.
  function filterMarkup(c) {
    var a = (c.sharpen * 0.8).toFixed(3);
    var k = '0 -' + a + ' 0 -' + a + ' ' + (1 + 4 * a).toFixed(3) + ' -' + a + ' 0 -' + a + ' 0';
    var h = '';
    h += '<feConvolveMatrix order="3" kernelMatrix="' + k + '" divisor="1" bias="0" edgeMode="duplicate" preserveAlpha="true" result="a"/>';
    h += '<feColorMatrix in="a" type="saturate" values="' + c.sat.toFixed(3) + '" result="b"/>';
    h += '<feComponentTransfer in="b" result="c">' +
      '<feFuncR type="table" tableValues="' + curve(c, 0) + '"/>' +
      '<feFuncG type="table" tableValues="' + curve(c, 1) + '"/>' +
      '<feFuncB type="table" tableValues="' + curve(c, 2) + '"/></feComponentTransfer>';
    var last = 'c';
    if (c.vig > 0.01) {
      h += '<feImage href="' + vignetteUri(c.vig) + '" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="v"/>';
      h += '<feBlend in="c" in2="v" mode="multiply" result="d"/>';
      last = 'd';
    }
    if (c.grain > 0.01) {
      var g = (c.grain * 0.9).toFixed(3), ic = (0.5 - 0.5 * c.grain * 0.9).toFixed(3);
      h += '<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="1" seed="3" result="n">' +
        '<animate attributeName="seed" values="1;2;3;4;5;6;7;8" dur="0.32s" calcMode="discrete" repeatCount="indefinite"/></feTurbulence>';
      h += '<feColorMatrix in="n" type="matrix" values="0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0 0 0 0 1" result="n2"/>';
      h += '<feComponentTransfer in="n2" result="n3"><feFuncR type="linear" slope="' + g + '" intercept="' + ic + '"/>' +
        '<feFuncG type="linear" slope="' + g + '" intercept="' + ic + '"/><feFuncB type="linear" slope="' + g + '" intercept="' + ic + '"/></feComponentTransfer>';
      h += '<feBlend in="n3" in2="' + last + '" mode="soft-light"/>';
    }
    return h;
  }

  g.CineLensCore = { LOOKS: LOOKS, DEFAULTS: DEFAULTS, normalize: normalize, compute: compute,
    isNeutral: isNeutral, filterMarkup: filterMarkup, findLook: findLook };
})(typeof window !== 'undefined' ? window : this);
