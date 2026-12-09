(function () {
  'use strict';

  if (window.lucide) window.lucide.createIcons();
  var prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var htmlEl = document.documentElement;

  /* ---------------------------------------------------------
     1. TOAST & LIVE DELHI IST CLOCK (HEADER + MOBILE DRAWER)
     --------------------------------------------------------- */
  var toastTimer = null;
  function showToast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 2600);
  }

  function tickClock() {
    var desktopEl = document.getElementById('ist-clock');
    var mobileEl = document.getElementById('ist-clock-mobile');
    try {
      var formatted = 'IST ' + new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false
      }).format(new Date());
      if (desktopEl) desktopEl.textContent = formatted;
      if (mobileEl) mobileEl.textContent = formatted;
    } catch (e) {}
  }
  tickClock();
  setInterval(tickClock, 15000);

  /* ---------------------------------------------------------
     1B. ZERO-BUFFER WEB AUDIO API TACTILE SOUND ENGINE (SFX)
     --------------------------------------------------------- */
  var SFX = (function () {
    var KEY = 'mesum_sfx_muted_v1';
    var rmq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var ctx = null;
    var master = null;
    var muted = false;
    var last = Object.create(null);

    try { muted = localStorage.getItem(KEY) === '1'; } catch (e) {}

    function unlock() {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!ctx) {
        ctx = new Ctx();
        master = ctx.createGain();
        master.gain.setValueAtTime(muted ? 0.0001 : 1, ctx.currentTime);
        master.connect(ctx.destination);
      }
      if (ctx.state !== 'running') ctx.resume().catch(function () {});
    }

    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && ctx && ctx.state === 'running') ctx.suspend().catch(function () {});
    });

    function canPlay(id, minGapMs) {
      if (muted || document.hidden || (rmq && rmq.matches) || !ctx || ctx.state !== 'running') return false;
      var now = performance.now();
      if (now - (last[id] || 0) < minGapMs) return false;
      last[id] = now;
      return true;
    }

    function tone(type, f0, f1, peak, atk, dur, delay) {
      var d = delay || 0;
      var t = ctx.currentTime + d;
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.min(peak, 0.05), t + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + dur + 0.015);
      osc.onended = function () { try { osc.disconnect(); g.disconnect(); } catch (e) {} };
    }

    return {
      setMuted: function (next) {
        muted = !!next;
        try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) {}
        if (ctx && master) {
          master.gain.cancelScheduledValues(ctx.currentTime);
          master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), ctx.currentTime);
          master.gain.exponentialRampToValueAtTime(muted ? 0.0001 : 1, ctx.currentTime + 0.015);
        }
      },
      isMuted: function () { return muted; },
      hover: function () { if (canPlay('hover', 120)) tone('sine', 1680, 1340, 0.012, 0.005, 0.028); },
      click: function () {
        if (!canPlay('click', 35)) return;
        tone('triangle', 210, 72, 0.040, 0.003, 0.044);
        tone('sine', 1200, 480, 0.014, 0.002, 0.016);
      },
      theme: function (toDark) {
        if (!canPlay('theme', 120)) return;
        tone('sine', toDark ? 659.25 : 523.25, toDark ? 659.25 : 523.25, 0.030, 0.006, 0.14);
        tone('sine', toDark ? 440 : 659.25, toDark ? 440 : 659.25, 0.030, 0.006, 0.14, 0.055);
      },
      n8nStep: function (i) {
        if (!canPlay('n8n', 80)) return;
        var scale = [0, 2, 4, 7, 9, 12];
        var f = 440 * Math.pow(2, scale[i % scale.length] / 12);
        tone('sine', f, f, 0.028, 0.005, 0.13);
        tone('sine', f * 2, f * 2, 0.008, 0.005, 0.10);
      },
      ghostPop: function () {
        if (!canPlay('ghost', 180)) return;
        tone('sine', 392, 784, 0.036, 0.005, 0.08);
        tone('triangle', 1046.5, 1318.5, 0.020, 0.010, 0.20, 0.045);
      }
    };
  })();

  (function initSfxToggle() {
    var btn = document.getElementById('sfx-toggle');
    var icOn = document.getElementById('sfx-icon-on');
    var icOff = document.getElementById('sfx-icon-off');
    function syncSfxUi() {
      var m = SFX.isMuted();
      if (btn) btn.setAttribute('aria-pressed', String(m));
      if (icOn) icOn.classList.toggle('hidden', m);
      if (icOff) icOff.classList.toggle('hidden', !m);
    }
    syncSfxUi();
    if (btn) {
      btn.addEventListener('click', function () {
        var next = !SFX.isMuted();
        SFX.setMuted(next);
        syncSfxUi();
        if (!next) SFX.click();
        showToast(next ? 'Interface sounds muted' : 'Tactile UI sounds active');
      });
    }

    var hoverSel = '.nav-link, .btn-ink, .btn-outline, .work-card, .manifesto-tab, .n8n-node, .faq-btn, .filter-pill';
    var lastHoverEl = null;
    document.addEventListener('pointerover', function (e) {
      if (e.pointerType !== 'mouse') return;
      var match = e.target && e.target.closest ? e.target.closest(hoverSel) : null;
      if (match && match !== lastHoverEl) {
        lastHoverEl = match;
        SFX.hover();
      } else if (!match) {
        lastHoverEl = null;
      }
    }, { passive: true });
    document.addEventListener('pointerleave', function () { lastHoverEl = null; });
    document.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('button, a.btn-ink, a.btn-outline, .work-card, .n8n-node')) {
        if (!e.target.closest('#mesum-finale-stage') && !e.target.closest('#theme-toggle')) SFX.click();
      }
    });
  })();

  /* ---------------------------------------------------------
     2. ONE-CLICK LIGHT / DARK THEME CONTROLLER
     --------------------------------------------------------- */
  var themeBtn = document.getElementById('theme-toggle');
  var colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  var themeListeners = [];

  function isDarkMode() {
    return htmlEl.getAttribute('data-theme') === 'dark';
  }

  function setTheme(dark, animate) {
    if (animate && !prefersReduced) {
      htmlEl.classList.add('theme-transitioning');
      setTimeout(function () { htmlEl.classList.remove('theme-transitioning'); }, 450);
    }
    if (dark) htmlEl.setAttribute('data-theme', 'dark');
    else htmlEl.removeAttribute('data-theme');
    if (colorSchemeMeta) colorSchemeMeta.setAttribute('content', dark ? 'dark' : 'light');
    if (themeBtn) themeBtn.setAttribute('aria-pressed', String(dark));
    try { localStorage.setItem('mesum_theme_v4', dark ? 'dark' : 'light'); } catch (e) {}
    themeListeners.forEach(function (fn) { fn(dark, animate); });
  }

  if (themeBtn) {
    themeBtn.setAttribute('aria-pressed', String(isDarkMode()));
    themeBtn.addEventListener('click', function () {
      var nextDark = !isDarkMode();
      setTheme(nextDark, true);
      SFX.theme(nextDark);
      showToast(nextDark ? 'Dark design screen active' : 'White gallery screen active');
    });
  }

  window.addEventListener('storage', function (e) {
    if (e.key === 'mesum_theme_v4') {
      setTheme(e.newValue !== 'light', false);
    }
  });

  /* ---------------------------------------------------------
     3. ANIMATED NAVBAR & ACCESSIBLE MOBILE DRAWER
     --------------------------------------------------------- */
  (function initNavbar() {
    var header = document.getElementById('site-header');
    var progressBar = document.getElementById('nav-progress');
    var navWrap = document.getElementById('desktop-nav') || document.querySelector('.nav-links-wrap');
    var indicator = document.getElementById('nav-indicator');
    var links = navWrap ? Array.from(navWrap.querySelectorAll('.nav-link')) : [];
    var activeLink = null;

    function moveIndicator(targetEl) {
      if (!indicator) return;
      if (!targetEl) {
        if (window.gsap) window.gsap.to(indicator, { opacity: 0, duration: 0.22, overwrite: 'auto' });
        else indicator.style.opacity = '0';
        return;
      }
      var x = targetEl.offsetLeft;
      var w = targetEl.offsetWidth;
      if (window.gsap) {
        window.gsap.to(indicator, { x: x, width: w, opacity: 1, duration: 0.32, ease: 'power3.out', overwrite: 'auto' });
      } else {
        indicator.style.transform = 'translateX(' + x + 'px)';
        indicator.style.width = w + 'px';
        indicator.style.opacity = '1';
      }
    }

    links.forEach(function (link) {
      link.addEventListener('mouseenter', function () { moveIndicator(link); });
      link.addEventListener('focus', function () { moveIndicator(link); });
    });
    if (navWrap) {
      navWrap.addEventListener('mouseleave', function () { moveIndicator(activeLink); });
    }

    if ('IntersectionObserver' in window && links.length) {
      var map = new Map();
      links.forEach(function (l) {
        var id = l.getAttribute('data-section');
        var sec = id ? document.getElementById(id) : null;
        if (sec) map.set(sec, l);
      });
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            links.forEach(function (l) { l.classList.remove('is-active'); });
            activeLink = map.get(entry.target) || null;
            if (activeLink) {
              activeLink.classList.add('is-active');
              if (navWrap && !navWrap.matches(':hover')) moveIndicator(activeLink);
            }
          }
        });
      }, { rootMargin: '-38% 0px -52% 0px', threshold: 0 });
      map.forEach(function (_, sec) { io.observe(sec); });
    }

    function onScroll() {
      if (header) header.classList.toggle('is-scrolled', window.scrollY > 20);
      if (progressBar) {
        var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        progressBar.style.transform = 'scaleX(' + Math.min(1, Math.max(0, window.scrollY / max)) + ')';
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { if (activeLink) moveIndicator(activeLink); }, { passive: true });
    onScroll();

    // Mobile Navigation Drawer
    var mobToggle = document.getElementById('mobile-menu-toggle');
    var mobDrawer = document.getElementById('mobile-drawer');
    var mobBackdrop = document.getElementById('mobile-backdrop');
    var mobOpenIcon = document.getElementById('mob-icon-open');
    var mobCloseIcon = document.getElementById('mob-icon-close');

    function setMobileDrawer(open) {
      if (!mobToggle || !mobDrawer) return;
      mobToggle.setAttribute('aria-expanded', String(open));
      mobDrawer.classList.toggle('is-open', open);
      mobDrawer.inert = !open;
      if (mobBackdrop) mobBackdrop.classList.toggle('is-open', open);
      if (mobOpenIcon) mobOpenIcon.classList.toggle('hidden', open);
      if (mobCloseIcon) mobCloseIcon.classList.toggle('hidden', !open);
      if (open) {
        var firstLink = mobDrawer.querySelector('a');
        if (firstLink) firstLink.focus();
      }
    }

    if (mobToggle && mobDrawer) {
      mobDrawer.inert = true;
      mobToggle.addEventListener('click', function () {
        var isOpen = mobToggle.getAttribute('aria-expanded') === 'true';
        setMobileDrawer(!isOpen);
      });
      if (mobBackdrop) {
        mobBackdrop.addEventListener('click', function () { setMobileDrawer(false); });
      }
      mobDrawer.querySelectorAll('a').forEach(function (a) {
        a.addEventListener('click', function () { setMobileDrawer(false); });
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && mobToggle.getAttribute('aria-expanded') === 'true') {
          setMobileDrawer(false);
          mobToggle.focus();
        }
      });
    }
  })();

  /* ---------------------------------------------------------
     4. GLSL ARCHITECTURAL TOPOGRAPHY HERO (LIGHT + DARK MORPH)
     --------------------------------------------------------- */
  var heroStage = document.getElementById('hero-stage');
  var webglCanvas = document.getElementById('webgl-canvas');
  var fallbackCanvas = document.getElementById('fallback-canvas');
  var useFallback2D = false;
  var isHeroVisible = true;

  var targetMouse = { x: 0.68, y: 0.58 };
  var smoothMouse = { x: 0.68, y: 0.58 };
  var lastMouse = { x: 0.68, y: 0.58 };

  var renderer = null;
  var scene = null;
  var camera = null;
  var uniforms = null;
  var darkVal = { v: isDarkMode() ? 1.0 : 0.0 };
  var fbAccent = 0.0;
  var fbFreq = 13.0;

  themeListeners.push(function (dark, animate) {
    var target = dark ? 1.0 : 0.0;
    if (window.gsap && animate && !prefersReduced) {
      window.gsap.to(darkVal, { v: target, duration: 0.65, ease: 'power2.inOut', overwrite: 'auto' });
    } else {
      darkVal.v = target;
    }
  });

  function initWebGLHero() {
    if (!window.THREE || !webglCanvas || !heroStage) {
      useFallback2D = true;
      return;
    }
    try {
      var glProbe = webglCanvas.getContext('webgl2', { powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true })
        || webglCanvas.getContext('webgl', { powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
      if (!glProbe) { useFallback2D = true; return; }
      renderer = new THREE.WebGLRenderer({
        canvas: webglCanvas,
        context: glProbe,
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance'
      });
      webglCanvas.addEventListener('webglcontextlost', function (ev) {
        ev.preventDefault();
        useFallback2D = true;
        webglCanvas.style.display = 'none';
        if (fallbackCanvas) fallbackCanvas.style.display = 'block';
      }, false);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(heroStage.clientWidth, heroStage.clientHeight);

      scene = new THREE.Scene();
      camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

      uniforms = {
        uTime:        { value: prefersReduced ? 2.4 : 0.0 },
        uResolution:  { value: new THREE.Vector2(heroStage.clientWidth, heroStage.clientHeight) },
        uMouse:       { value: new THREE.Vector2(0.68, 0.58) },
        uVelocity:    { value: 0.0 },
        uAccentMix:   { value: 0.0 },
        uContourFreq: { value: 13.0 },
        uScroll:      { value: 0.0 },
        uDarkMode:    { value: darkVal.v }
      };

      var vertexShader = [
        'varying vec2 vUv;',
        'void main() {',
        '  vUv = uv;',
        '  gl_Position = vec4(position.xy, 0.0, 1.0);',
        '}'
      ].join('\n');

      var fragmentShader = [
        'precision highp float;',
        'varying vec2 vUv;',
        'uniform float uTime;',
        'uniform vec2  uResolution;',
        'uniform vec2  uMouse;',
        'uniform float uVelocity;',
        'uniform float uAccentMix;',
        'uniform float uContourFreq;',
        'uniform float uScroll;',
        'uniform float uDarkMode;',
        '',
        'vec2 hash2(vec2 p) {',
        '  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));',
        '  return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);',
        '}',
        '',
        'float noise(vec2 p) {',
        '  vec2 i = floor(p);',
        '  vec2 f = fract(p);',
        '  vec2 u = f * f * (3.0 - 2.0 * f);',
        '  return mix(',
        '    mix(dot(hash2(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0)),',
        '        dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),',
        '    mix(dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)),',
        '        dot(hash2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x),',
        '    u.y',
        '  );',
        '}',
        '',
        'float fbm(vec2 p) {',
        '  float v = 0.0;',
        '  float a = 0.5;',
        '  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);',
        '  for (int i = 0; i < 4; i++) {',
        '    v += a * noise(p);',
        '    p = rot * p * 2.03;',
        '    a *= 0.5;',
        '  }',
        '  return v;',
        '}',
        '',
        'void main() {',
        '  vec2 uv = vUv;',
        '  float aspect = uResolution.x / max(uResolution.y, 1.0);',
        '  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);',
        '  vec2 m = (uMouse - 0.5) * vec2(aspect, 1.0);',
        '',
        '  vec2 diff = p - m;',
        '  float dist = length(diff);',
        '  float ripple = sin(dist * 18.0 - uTime * 3.2) * exp(-dist * 3.4) * (0.018 + uVelocity * 0.048);',
        '  vec2 dir = diff / max(dist, 0.001);',
        '  vec2 qUv = p + dir * ripple + vec2(0.0, uScroll * 0.22);',
        '',
        '  float t = uTime * 0.14;',
        '  vec2 q = vec2(',
        '    fbm(qUv * 1.45 + vec2(t, -t * 0.6)),',
        '    fbm(qUv * 1.45 + vec2(-t * 0.5, t * 0.8) + vec2(5.2, 1.3))',
        '  );',
        '  float field = fbm(qUv * 1.85 + q * 1.35 + vec2(t * 0.35, -t * 0.25));',
        '  float h = clamp(field * 0.65 + 0.52, 0.0, 1.0);',
        '',
        '  vec3 paper     = mix(vec3(0.9569, 0.9490, 0.9255), vec3(0.0431, 0.0431, 0.0549), uDarkMode);',
        '  vec3 paper2    = mix(vec3(0.9176, 0.9020, 0.8627), vec3(0.0902, 0.0941, 0.1255), uDarkMode);',
        '  vec3 specCol   = mix(vec3(1.0000, 1.0000, 1.0000), vec3(0.1800, 0.2100, 0.3200), uDarkMode);',
        '  vec3 cobalt    = mix(vec3(0.1059, 0.2314, 0.9608), vec3(0.3020, 0.4196, 1.0000), uDarkMode);',
        '  vec3 persimmon = mix(vec3(0.9098, 0.2902, 0.1529), vec3(1.0000, 0.3922, 0.2588), uDarkMode);',
        '  vec3 accent    = mix(cobalt, persimmon, uAccentMix);',
        '',
        '  float focalDist = length((uv - vec2(0.68, 0.60)) * vec2(aspect * 0.78, 1.05));',
        '  float focalMask = 1.0 - smoothstep(0.12, 0.98, focalDist);',
        '  float textSafe = smoothstep(0.08, 0.62, length((uv - vec2(0.22, 0.30)) * vec2(aspect * 0.65, 1.15)));',
        '  float intensity = clamp(focalMask * 0.92 + (1.0 - focalMask) * 0.24, 0.0, 1.0) * mix(0.28, 1.0, textSafe);',
        '',
        '  vec3 col = mix(paper, paper2, smoothstep(0.25, 0.75, h));',
        '  float ridge = smoothstep(0.58, 0.84, h);',
        '  col = mix(col, specCol, ridge * 0.62 * intensity);',
        '',
        '  float ribbon = smoothstep(0.40, 0.76, q.x * 0.5 + 0.5) * smoothstep(0.26, 0.78, h);',
        '  float deepCore = smoothstep(0.56, 0.86, ribbon);',
        '  col = mix(col, mix(paper, accent, mix(0.24, 0.42, uDarkMode)), ribbon * 0.78 * intensity);',
        '  col = mix(col, accent, deepCore * mix(0.62, 0.55, uDarkMode) * intensity);',
        '',
        '  float bands = fract(h * uContourFreq);',
        '  float contour = 1.0 - smoothstep(0.0, 0.045, min(bands, 1.0 - bands));',
        '  vec3 baseLine = mix(vec3(0.067, 0.067, 0.075), vec3(0.45, 0.50, 0.68), uDarkMode);',
        '  vec3 lineCol = mix(baseLine, accent, deepCore * 0.85 + mix(0.28, 0.55, uDarkMode));',
        '  col = mix(col, lineCol, contour * (mix(0.14, 0.22, uDarkMode) + mix(0.25, 0.45, uDarkMode) * intensity));',
        '',
        '  float grain = (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.02;',
        '  col += grain;',
        '',
        '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
        '}'
      ].join('\n');

      var mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.ShaderMaterial({ vertexShader: vertexShader, fragmentShader: fragmentShader, uniforms: uniforms })
      );
      scene.add(mesh);
      window.addEventListener('pagehide', function () {
        try {
          if (mesh && mesh.geometry) mesh.geometry.dispose();
          if (mesh && mesh.material) mesh.material.dispose();
          if (renderer) renderer.dispose();
        } catch (e) {}
      });
    } catch (err) {
      renderer = null;
      useFallback2D = true;
    }
  }
  initWebGLHero();

  var fctx = fallbackCanvas ? fallbackCanvas.getContext('2d') : null;
  if (useFallback2D && webglCanvas && fallbackCanvas) {
    webglCanvas.style.display = 'none';
    fallbackCanvas.style.display = 'block';
  }

  function drawFallbackTopography(t) {
    if (!fctx || !heroStage) return;
    var w = heroStage.clientWidth;
    var h = heroStage.clientHeight;
    if (!w || !h) return;
    var dm = darkVal.v;
    var rBg = Math.round(244 + (11 - 244) * dm);
    var gBg = Math.round(242 + (11 - 242) * dm);
    var bBg = Math.round(236 + (14 - 236) * dm);
    fctx.fillStyle = 'rgb(' + rBg + ',' + gBg + ',' + bBg + ')';
    fctx.fillRect(0, 0, w, h);

    var lines = Math.round(fbFreq * 1.3);
    fctx.lineWidth = 1;
    for (var i = 0; i < lines; i++) {
      var ratio = i / lines;
      fctx.beginPath();
      var strokeRgb = fbAccent > 0.5 ? (dm > 0.5 ? '255,100,66' : '194,53,22') : (dm > 0.5 ? '77,107,255' : '27,59,245');
      var alpha = 0.07 + Math.sin(ratio * Math.PI) * (0.20 + dm * 0.14);
      fctx.strokeStyle = i % 3 === 0 ? 'rgba(' + strokeRgb + ',' + alpha.toFixed(3) + ')' : (dm > 0.5 ? 'rgba(244,242,236,0.09)' : 'rgba(17,17,19,0.09)');
      for (var x = 0; x <= w; x += 24) {
        var nx = x / w;
        var wave = Math.sin(nx * 4.2 + t * 0.55 + ratio * 5.0) * (34 + ratio * 26) + Math.cos(nx * 2.1 - t * 0.35 + ratio * 3.2) * 24;
        var y = h * (0.14 + ratio * 0.68) + wave - nx * h * 0.12;
        if (x === 0) fctx.moveTo(x, y);
        else fctx.lineTo(x, y);
      }
      fctx.stroke();
    }
  }

  function handleResize() {
    if (!heroStage) return;
    var w = heroStage.clientWidth || window.innerWidth;
    var h = heroStage.clientHeight || window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (renderer && uniforms) {
      renderer.setSize(w, h);
      uniforms.uResolution.value.set(w, h);
    }
    if (useFallback2D && fallbackCanvas && fctx) {
      fallbackCanvas.width = Math.floor(w * dpr);
      fallbackCanvas.height = Math.floor(h * dpr);
      fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawFallbackTopography(0);
    }
  }
  window.addEventListener('resize', handleResize);
  handleResize();

  if (heroStage) {
    heroStage.addEventListener('pointermove', function (e) {
      var rect = heroStage.getBoundingClientRect();
      targetMouse.x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      targetMouse.y = Math.max(0, Math.min(1, 1.0 - (e.clientY - rect.top) / Math.max(1, rect.height)));
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        isHeroVisible = entries[0].isIntersecting;
      }, { threshold: 0 }).observe(heroStage);
    }
  }

  var clock = window.THREE ? new THREE.Clock() : null;
  var fallbackTime = 0;

  function animateHero() {
    if (isHeroVisible && !document.hidden) {
      smoothMouse.x += (targetMouse.x - smoothMouse.x) * 0.08;
      smoothMouse.y += (targetMouse.y - smoothMouse.y) * 0.08;
      var dx = smoothMouse.x - lastMouse.x;
      var dy = smoothMouse.y - lastMouse.y;
      var speed = Math.min(1.0, Math.hypot(dx, dy) * 28.0);
      lastMouse.x = smoothMouse.x;
      lastMouse.y = smoothMouse.y;

      if (renderer && scene && camera && uniforms) {
        if (!prefersReduced && clock) uniforms.uTime.value = clock.getElapsedTime();
        uniforms.uMouse.value.set(smoothMouse.x, smoothMouse.y);
        uniforms.uVelocity.value += (speed - uniforms.uVelocity.value) * 0.12;
        uniforms.uDarkMode.value = darkVal.v;
        renderer.render(scene, camera);
      } else if (useFallback2D) {
        if (!prefersReduced) fallbackTime += 0.016;
        drawFallbackTopography(fallbackTime);
      }
    }
    requestAnimationFrame(animateHero);
  }
  requestAnimationFrame(animateHero);

  /* ---------------------------------------------------------
     5. GSAP HERO CHOREOGRAPHY & MANIFESTO RAIL
     --------------------------------------------------------- */
  if (window.gsap) {
    if (window.ScrollTrigger) window.gsap.registerPlugin(window.ScrollTrigger);

    if (!prefersReduced) {
      var tl = window.gsap.timeline({ defaults: { ease: 'expo.out' } });
      tl.from('.hero-line', { yPercent: 32, duration: 0.72, stagger: 0.08 }, 0.02)
        .from('.hero-sub', { y: 10, duration: 0.58 }, 0.12)
        .from('.hero-ctas > *', { y: 8, duration: 0.5, stagger: 0.06 }, 0.18);
    }

    if (uniforms && window.ScrollTrigger) {
      window.ScrollTrigger.create({
        trigger: '#hero-stage',
        start: 'top top',
        end: 'bottom top',
        scrub: true,
        onUpdate: function (self) { uniforms.uScroll.value = self.progress; }
      });
    }

    if (!prefersReduced) {
      document.querySelectorAll('.magnetic-btn').forEach(function (btn) {
        btn.addEventListener('pointermove', function (e) {
          var r = btn.getBoundingClientRect();
          var x = ((e.clientX - r.left) / r.width - 0.5) * 9;
          var y = ((e.clientY - r.top) / r.height - 0.5) * 7;
          window.gsap.to(btn, { x: x, y: y, duration: 0.28, ease: 'power2.out' });
        });
        btn.addEventListener('pointerleave', function () {
          window.gsap.to(btn, { x: 0, y: 0, duration: 0.5, ease: 'elastic.out(1, 0.5)' });
        });
      });
    }
  }

  var tabs = document.querySelectorAll('.manifesto-tab');
  tabs.forEach(function (tab) {
    function activateTab() {
      tabs.forEach(function (t) { t.setAttribute('data-active', t === tab ? 'true' : 'false'); });
      var nextAccent = parseFloat(tab.getAttribute('data-accent') || '0');
      var nextFreq = parseFloat(tab.getAttribute('data-freq') || '13');
      fbAccent = nextAccent;
      fbFreq = nextFreq;
      if (uniforms && window.gsap) {
        window.gsap.to(uniforms.uAccentMix, { value: nextAccent, duration: 0.85, ease: 'power3.out' });
        window.gsap.to(uniforms.uContourFreq, { value: nextFreq, duration: 0.85, ease: 'power3.out' });
      } else if (uniforms) {
        uniforms.uAccentMix.value = nextAccent;
        uniforms.uContourFreq.value = nextFreq;
      }
    }
    tab.addEventListener('mouseenter', activateTab);
    tab.addEventListener('click', activateTab);
    tab.addEventListener('focus', activateTab);
  });

  /* ---------------------------------------------------------
     6. SELECTED WORK FILTER & NATIVE <DIALOG> CASE MODAL
     --------------------------------------------------------- */
  var workCards = document.querySelectorAll('.work-card');
  var caseDetails = {
    'flagship-3d': {
      tag: '01 · LUXURY 3D WEBSITE',
      title: 'Interactive 3D Brand Flagship',
      problem: 'Premium brands lose high-value buyers when their website looks like a generic template or lags on phones.',
      built: 'A custom-coded interactive storefront with lightweight 3D product presentation, crisp editorial typography, and instant mobile loading.',
      outcome: 'Visitors stay longer, immediately trust the brand\'s quality, and click straight to purchase or book a call without friction.',
      metrics: [
        { k: 'MOBILE FIRST LOAD', v: '0.8s' },
        { k: 'TIME ON PAGE', v: '2.6× Longer' },
        { k: 'INQUIRY CLICKS', v: '+41% Lift' }
      ]
    },
    'n8n-engine': {
      tag: '02 · CUSTOM N8N AUTOMATION',
      title: '24/7 Lead-to-Booking Engine',
      problem: 'Warm leads go cold when inquiries sit in an inbox overnight or wait for manual back-and-forth emails.',
      built: 'A self-hosted n8n automation pipeline that captures every form or DM, sends a tailored reply in seconds, logs the contact in your CRM, and shares your booking link.',
      outcome: 'Your calendar fills automatically around the clock, and you stop wasting hours on manual copy-paste admin work.',
      metrics: [
        { k: '24/7 LEAD REPLY', v: '< 45 sec' },
        { k: 'ADMIN SAVED', v: '14 hrs / wk' },
        { k: 'DROPPED LEADS', v: '0%' }
      ]
    },
    'unified-intake': {
      tag: '03 · WEBSITE + AUTOMATION',
      title: 'Website + Automated Client Intake',
      problem: 'Hiring a separate web designer and automation freelancer creates fragile forms, missed leads, and finger-pointing when something breaks.',
      built: 'A single, end-to-end architecture where a high-trust editorial website feeds directly into an automated qualification, CRM, and booking dashboard.',
      outcome: 'Every visitor sees a flagship brand on the front end and experiences an instant, zero-friction booking flow behind the scenes.',
      metrics: [
        { k: 'SYSTEMS TO MANAGE', v: '1 Unified Build' },
        { k: 'BOOKING SPEED', v: '3.1× Faster' },
        { k: 'OWNERSHIP', v: '100% Client-Owned' }
      ]
    }
  };

  var modal = document.getElementById('case-modal');

  function openCaseModal(card) {
    var key = card.getAttribute('data-case');
    var d = caseDetails[key];
    if (!d || !modal) return;

    document.getElementById('m-tag').textContent = d.tag;
    document.getElementById('m-title').textContent = d.title;
    document.getElementById('m-problem').textContent = d.problem;
    document.getElementById('m-built').textContent = d.built;
    document.getElementById('m-outcome').textContent = d.outcome;

    var mVisual = document.getElementById('m-visual');
    if (mVisual) {
      mVisual.replaceChildren();
      var srcPreview = card.querySelector('.work-preview');
      if (srcPreview && srcPreview.firstElementChild) {
        mVisual.appendChild(srcPreview.firstElementChild.cloneNode(true));
      }
    }

    var metricsWrap = document.getElementById('m-metrics');
    if (metricsWrap) {
      metricsWrap.replaceChildren();
      d.metrics.forEach(function (m) {
        var box = document.createElement('div');
        box.className = 'p-3.5 rounded-xl bg-white hair';
        var kEl = document.createElement('div');
        kEl.className = 'text-[#57544E] text-[10px]';
        kEl.textContent = m.k;
        var vEl = document.createElement('div');
        vEl.className = 'text-[#111113] font-semibold mt-1 text-sm';
        vEl.textContent = m.v;
        box.appendChild(kEl);
        box.appendChild(vEl);
        metricsWrap.appendChild(box);
      });
    }

    if (typeof modal.showModal === 'function') {
      if (!modal.open) modal.showModal();
    } else {
      modal.setAttribute('open', '');
    }
  }

  function closeModal() {
    if (!modal) return;
    if (typeof modal.close === 'function' && modal.open) {
      modal.close();
    } else {
      modal.removeAttribute('open');
    }
  }

  workCards.forEach(function (card) {
    card.addEventListener('click', function () {
      openCaseModal(card);
    });
  });

  if (modal) {
    modal.addEventListener('close', function () {
      modal.returnValue = '';
    });
    // Progressive enhancement fallback for browsers lacking <dialog closedby="any">
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      var outside = function (e) {
        var r = modal.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      var pressedOutside = false;
      modal.addEventListener('pointerdown', function (e) { pressedOutside = outside(e); });
      modal.addEventListener('pointerup', function (e) { if (pressedOutside && outside(e)) closeModal(); });
    }
  }

  var mClose = document.getElementById('m-close');
  var mCta = document.getElementById('m-cta');
  if (mClose) mClose.addEventListener('click', closeModal);
  if (mCta) mCta.addEventListener('click', closeModal);

  document.querySelectorAll('.filter-pill').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var f = btn.getAttribute('data-filter');
      document.querySelectorAll('.filter-pill').forEach(function (b) {
        var on = b === btn;
        b.className = on
          ? 'filter-pill px-4 py-2 rounded-full bg-[#111113] text-[#F4F2EC] hover:bg-[#1B3BF5] transition-colors'
          : 'filter-pill px-4 py-2 rounded-full hair text-[#3A3936] hover:border-[#1B3BF5] hover:text-[#1B3BF5] transition-colors';
      });
      workCards.forEach(function (c) {
        var cats = (c.getAttribute('data-category') || '').split(' ');
        c.style.display = (f === 'all' || cats.includes(f)) ? 'flex' : 'none';
      });
    });
  });

  /* ---------------------------------------------------------
     7. INTERACTIVE N8N LAB SIMULATOR
     --------------------------------------------------------- */
  var specs = {
    webhook: {
      title: 'Webhook ACK',
      desc: 'Verifies raw-body HMAC signature and immediately returns HTTP 202 Accepted in under 50ms so forms and gateways never time out or trigger duplicate retry storms.',
      guard: 'Async HTTP 202 ACK', retry: 'HMAC + 300s Window', lat: '< 50ms',
      log: '[01 · WEBHOOK] Raw-body HMAC verified · Returned HTTP 202 (38ms)'
    },
    idempotency: {
      title: 'Idempotency Guard',
      desc: 'Acquires a 3-state atomic lease keyed by lead hash so double-clicked submissions never create duplicate CRM deals or send duplicate emails.',
      guard: 'Atomic Unique Lease', retry: 'Drop Duplicates Safely', lat: '18ms',
      log: '[02 · IDEMPOTENCY] Lease acquired key=lead_7c41 · 0 duplicates (18ms)'
    },
    qualify: {
      title: 'AI Qualifier',
      desc: 'Classifies incoming brief into Luxury Web, Custom n8n, or Dual-Pillar scope using a strict typed JSON schema with zero hallucinated fields.',
      guard: 'Zod Strict Schema', retry: '2x Backoff + Fallback', lat: '290ms',
      log: '[03 · AI QUALIFIER] Classified: DUAL-PILLAR · High-intent founder brief (290ms)'
    },
    crm: {
      title: 'CRM Upsert',
      desc: 'Upserts enriched contact & deal into Twenty CRM or HubSpot with source attribution behind a 429 backoff queue.',
      guard: '429 Token-Bucket', retry: 'Exponential + Jitter', lat: '92ms',
      log: '[04 · CRM UPSERT] Record #CRM-419 synced · Stage: QUALIFIED (92ms)'
    },
    dispatch: {
      title: 'Cal.com + Founder Alert',
      desc: 'Routes a personalized Cal.com invite to the lead and pings Mesum with a concise brief card—locked to a test sink in staging environments.',
      guard: 'Staging Outbound Sink', retry: 'Dead-Letter Alert', lat: '115ms',
      log: '[05 · DISPATCH] Cal.com link sent + founder notified · COMPLETED (115ms)'
    }
  };
  var order = ['webhook', 'idempotency', 'qualify', 'crm', 'dispatch'];
  var nodes = document.querySelectorAll('.n8n-node');
  var simLog = document.getElementById('sim-log');
  var simBadge = document.getElementById('sim-badge');
  var simRunning = false;
  var timers = [];

  function pickNode(k) {
    var s = specs[k];
    if (!s) return;
    nodes.forEach(function (n) { n.classList.toggle('selected', n.getAttribute('data-node') === k); });
    document.getElementById('ins-title').textContent = s.title;
    document.getElementById('ins-desc').textContent = s.desc;
    document.getElementById('ins-guard').textContent = s.guard;
    document.getElementById('ins-retry').textContent = s.retry;
    document.getElementById('ins-lat').textContent = s.lat;
  }

  nodes.forEach(function (n) {
    n.addEventListener('click', function () { pickNode(n.getAttribute('data-node')); });
  });

  function resetSim() {
    timers.forEach(clearTimeout);
    timers = [];
    simRunning = false;
    nodes.forEach(function (n) { n.classList.remove('running', 'done'); });
    for (var i = 0; i < 4; i++) {
      var e = document.getElementById('edge-' + i);
      if (e) e.classList.remove('active');
    }
    if (simBadge) {
      simBadge.textContent = 'IDLE · READY';
      simBadge.className = 'px-3 py-1 rounded-full bg-[#F4F2EC] text-[#111113] hair';
    }
    if (simLog) {
      simLog.replaceChildren();
      var readyLine = document.createElement('div');
      readyLine.textContent = '[READY] Click any node to inspect engineering specs, or run a live simulation.';
      simLog.appendChild(readyLine);
    }
  }

  function runSim(label) {
    if (simRunning || !simLog || !simBadge) return;
    resetSim();
    simRunning = true;
    simLog.replaceChildren();
    var trigLine = document.createElement('div');
    trigLine.className = 'text-[#C23516] mb-1';
    trigLine.textContent = '[TRIGGER] Incoming lead: ' + String(label || 'Founder Inquiry (Organic Search)').slice(0, 140);
    simLog.appendChild(trigLine);
    simBadge.textContent = 'RUNNING...';
    simBadge.className = 'px-3 py-1 rounded-full bg-[#E84A27]/10 text-[#C23516] border border-[#E84A27]/30';

    order.forEach(function (k, idx) {
      timers.push(setTimeout(function () {
        var el = document.querySelector('.n8n-node[data-node="' + k + '"]');
        if (el) el.classList.add('running');
        pickNode(k);
        if (idx > 0) {
          var edge = document.getElementById('edge-' + (idx - 1));
          if (edge) edge.classList.add('active');
        }
      }, idx * 550));

      timers.push(setTimeout(function () {
        var el = document.querySelector('.n8n-node[data-node="' + k + '"]');
        if (el) { el.classList.remove('running'); el.classList.add('done'); }
        SFX.n8nStep(idx);
        var d = document.createElement('div');
        d.className = 'text-[#1B3BF5] mb-1';
        d.textContent = specs[k].log;
        simLog.appendChild(d);
        simLog.scrollTop = simLog.scrollHeight;
        if (idx === order.length - 1) {
          simRunning = false;
          simBadge.textContent = 'COMPLETED · 553ms';
          simBadge.className = 'px-3 py-1 rounded-full bg-[#1B3BF5]/10 text-[#1B3BF5] border border-[#1B3BF5]/30';
        }
      }, idx * 550 + 360));
    });
  }

  var runSimBtn = document.getElementById('run-sim-btn');
  var resetSimBtn = document.getElementById('reset-sim-btn');
  if (runSimBtn) runSimBtn.addEventListener('click', function () { runSim(); });
  if (resetSimBtn) resetSimBtn.addEventListener('click', resetSim);

  /* ---------------------------------------------------------
     8. FAQ, PUBLIC LINKS & BRIEF FORM (ZERO SILENT FAILURE)
     --------------------------------------------------------- */
  document.querySelectorAll('.faq-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var body = btn.nextElementSibling;
      var icon = btn.querySelector('svg');
      var open = !body.classList.contains('hidden');
      document.querySelectorAll('.faq-body').forEach(function (b) { b.classList.add('hidden'); });
      document.querySelectorAll('.faq-btn').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
      document.querySelectorAll('.faq-btn svg').forEach(function (ic) { ic.style.transform = 'rotate(0deg)'; });
      if (!open) {
        body.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
        if (icon) icon.style.transform = 'rotate(45deg)';
      }
    });
  });

  var copyEmailBtn = document.getElementById('copy-email');
  var emailTextEl = document.getElementById('email-text');
  if (copyEmailBtn) {
    copyEmailBtn.addEventListener('click', function () {
      var em = (emailTextEl && emailTextEl.textContent) || 'contact@mesumdev.in';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(em).then(function () { showToast('Copied ' + em); }).catch(function () { fbCopy(em); });
      } else fbCopy(em);
    });
  }
  function fbCopy(t) {
    var ta = document.createElement('textarea');
    ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); showToast('Copied ' + t); } catch (e) {}
    document.body.removeChild(ta);
  }

  var formLoadedAt = Date.now();

  async function solvePowClient(token, difficulty) {
    if (!window.crypto || !window.crypto.subtle) return '0';
    var enc = new TextEncoder();
    var prefix = '0'.repeat(difficulty);
    for (var n = 0; n < 250000; n++) {
      var buf = await window.crypto.subtle.digest('SHA-256', enc.encode(token + ':' + n));
      var hex = Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      if (hex.startsWith(prefix)) return String(n);
    }
    return '0';
  }

  function sendTelemetry(eventName, eventLabel) {
    try {
      if (!/^https?:/i.test(window.location.protocol)) return;
      var vp = window.innerWidth < 768 ? 'mobile' : (window.innerWidth < 1024 ? 'tablet' : 'desktop');
      var payload = JSON.stringify({
        event_name: eventName,
        event_label: eventLabel || null,
        referrer_host: document.referrer ? new URL(document.referrer).hostname : null,
        viewport_class: vp
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/v1/telemetry', new Blob([payload], { type: 'application/json' }));
      }
    } catch (e) {}
  }
  sendTelemetry('page_view', 'home');

  var briefForm = document.getElementById('brief-form');
  if (briefForm) {
    // Post-interaction ARIA & :user-invalid fallback sync (per modern-web-guidance)
    (function initFormValidationA11y() {
      var supportsUserInvalid = false;
      try { supportsUserInvalid = CSS.supports('selector(:user-invalid)'); } catch (e) {}
      var controls = Array.from(briefForm.querySelectorAll('input:not([type="hidden"]), select, textarea')).filter(function (el) {
        return el.id !== 'f-website';
      });
      var dirty = new WeakMap();
      var flagged = new WeakSet();
      var announced = new WeakSet();
      var announcer = document.createElement('div');
      announcer.setAttribute('aria-live', 'polite');
      announcer.className = 'visually-hidden';
      document.body.appendChild(announcer);
      var announceTimer = null;

      function linkError(el, shown) {
        var errId = el.getAttribute('data-error');
        if (!errId) return;
        var ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(function (id) { return id && id !== errId; });
        if (shown) ids.push(errId);
        if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
        else el.removeAttribute('aria-describedby');
      }

      function syncField(el, shouldAnnounce) {
        if (!el || !el.validity) return;
        var invalid = supportsUserInvalid ? el.matches(':user-invalid') : !el.validity.valid;
        if (!supportsUserInvalid) {
          el.classList.toggle('user-invalid-fallback', invalid);
        }
        if (invalid) {
          el.setAttribute('aria-invalid', 'true');
          linkError(el, true);
          flagged.add(el);
          if (shouldAnnounce && !announced.has(el)) {
            announced.add(el);
            var errEl = document.getElementById(el.getAttribute('data-error') || '');
            if (errEl) {
              clearTimeout(announceTimer);
              announcer.textContent = '';
              announceTimer = setTimeout(function () { announcer.textContent = errEl.textContent.trim(); }, 450);
            }
          }
        } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
          el.setAttribute('aria-invalid', 'false');
          linkError(el, false);
          flagged.delete(el);
          announced.delete(el);
        }
      }

      controls.forEach(function (el) {
        el.setAttribute('aria-invalid', 'false');
        el.addEventListener('input', function () {
          var st = dirty.get(el) || { edited: false, blurred: false };
          st.edited = true;
          dirty.set(el, st);
          if (supportsUserInvalid || st.blurred) syncField(el, false);
        });
        el.addEventListener('blur', function () {
          var st = dirty.get(el) || { edited: false, blurred: false };
          st.blurred = true;
          dirty.set(el, st);
          if (supportsUserInvalid || st.edited) syncField(el, true);
        });
        el.addEventListener('invalid', function () {
          dirty.set(el, { edited: true, blurred: true });
          announced.add(el);
          syncField(el, false);
        });
      });

      briefForm.addEventListener('reset', function () {
        setTimeout(function () {
          controls.forEach(function (el) {
            dirty.delete(el);
            flagged.delete(el);
            announced.delete(el);
            el.classList.remove('user-invalid-fallback');
            el.setAttribute('aria-invalid', 'false');
            linkError(el, false);
          });
        }, 0);
      });
    })();

    briefForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!briefForm.checkValidity()) {
        var firstInvalid = briefForm.querySelector(':invalid');
        if (firstInvalid && typeof firstInvalid.focus === 'function') firstInvalid.focus();
        briefForm.reportValidity();
        return;
      }
      var nameEl = document.getElementById('f-name');
      var emailEl = document.getElementById('f-email');
      var scopeEl = document.getElementById('f-scope');
      var msgEl = document.getElementById('f-msg');
      var hpEl = document.getElementById('f-website');
      var st = document.getElementById('f-status');
      var submitBtn = document.getElementById('f-submit');

      var name = nameEl.value.trim();
      var email = emailEl.value.trim();
      var scope = scopeEl.value;
      var msg = msgEl.value.trim();
      var hp = (hpEl && hpEl.value) || '';
      var idemKey = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : ('idem-' + Date.now());

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.dataset.origText = submitBtn.textContent;
        submitBtn.textContent = 'Verifying cryptographic challenge...';
      }

      try {
        if (!/^https?:/i.test(window.location.protocol)) {
          st.textContent = 'Local file preview · Simulated in n8n Lab for ' + name + '.';
          st.classList.remove('hidden');
          runSim(name + ' · ' + scope);
          showToast('Local preview simulated');
          return;
        }

        var chalRes = await fetch('/api/v1/challenge', { method: 'GET' });
        if (!chalRes.ok) {
          st.textContent = 'Unable to reach verification service (HTTP ' + chalRes.status + '). Your draft is preserved — email contact@mesumdev.in or book via Cal.com.';
          st.classList.remove('hidden');
          showToast('Verification unavailable');
          return;
        }

        var chal = await chalRes.json();
        var nonce = await solvePowClient(chal.token, chal.difficulty);
        if (submitBtn) submitBtn.textContent = 'Transmitting encrypted brief...';

        var params = new URLSearchParams(window.location.search);
        var r = await fetch('/api/v1/briefs', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idemKey,
            'X-Mesum-PoW-Token': chal.token,
            'X-Mesum-PoW-Nonce': nonce
          },
          body: JSON.stringify({
            name: name,
            email: email,
            scope: scope,
            brief: msg,
            website_url: hp,
            form_loaded_at: formLoadedAt,
            utm_source: params.get('utm_source') || undefined,
            utm_medium: params.get('utm_medium') || undefined,
            utm_campaign: params.get('utm_campaign') || undefined
          })
        });

        if (r.status === 202) {
          st.textContent = 'HTTP 202 · Verified, persisted & queued in Mesum\'s n8n pipeline.';
          st.classList.remove('hidden');
          sendTelemetry('brief_submitted', scope);
          runSim(name + ' · ' + scope);
          this.reset();
          showToast('Brief dispatched!');
        } else {
          var errJson = await r.json().catch(function () { return {}; });
          var reason = errJson.error || ('HTTP ' + r.status);
          st.textContent = 'Brief not sent (' + reason + '). Your draft is preserved — email contact@mesumdev.in or book directly on Cal.com.';
          st.classList.remove('hidden');
          showToast('Brief not sent — see notice');
        }
      } catch (err) {
        st.textContent = 'Network error while sending brief. Your draft is preserved — email contact@mesumdev.in or book directly on Cal.com.';
        st.classList.remove('hidden');
        showToast('Network error — draft preserved');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          if (submitBtn.dataset.origText) submitBtn.textContent = submitBtn.dataset.origText;
        }
      }
    });
  }

  /* ---------------------------------------------------------
     9. MONUMENTAL "MESUM" TUBE-LIGHT SPOTLIGHT + GHOSTS FINALE
     --------------------------------------------------------- */
  (function initMesumFinale() {
    var finale = document.getElementById('mesum-finale');
    var stage = document.getElementById('mesum-finale-stage');
    var sparksCanvas = document.getElementById('mesum-sparks');
    var tintLabel = document.getElementById('mesum-tint-label');
    if (!finale || !stage || !sparksCanvas) return;

    var baseChars = Array.from(stage.querySelectorAll('[data-layer="base"] .mesum-char'));
    var litChars  = Array.from(stage.querySelectorAll('[data-layer="lit"] .mesum-char'));

    var TINTS = [
      { name: 'COBALT',    hex: '#4D6BFF', rgb: '77, 107, 255' },
      { name: 'ICE WHITE', hex: '#E8F1FF', rgb: '232, 241, 255' },
      { name: 'PERSIMMON', hex: '#FF6442', rgb: '255, 100, 66' }
    ];
    var tintIdx = 0;

    function applyTint() {
      var t = TINTS[tintIdx];
      finale.style.setProperty('--tube-accent', t.hex);
      finale.style.setProperty('--tube-accent-rgb', t.rgb);
      if (tintLabel) tintLabel.textContent = '· ' + t.name;
    }
    applyTint();

    var spotPos = { x: 0, y: 0 };
    function setSpotVars() {
      finale.style.setProperty('--spot-x', spotPos.x.toFixed(1) + 'px');
      finale.style.setProperty('--spot-y', spotPos.y.toFixed(1) + 'px');
    }
    var glideX = window.gsap ? window.gsap.quickTo(spotPos, 'x', { duration: 0.22, ease: 'power3.out', onUpdate: setSpotVars }) : null;
    var glideY = window.gsap ? window.gsap.quickTo(spotPos, 'y', { duration: 0.22, ease: 'power3.out' }) : null;

    function updateSpotlight(clientX, clientY) {
      var rect = stage.getBoundingClientRect();
      var x = Math.max(0, Math.min(rect.width, clientX - rect.left));
      var y = Math.max(0, Math.min(rect.height, clientY - rect.top));
      if (glideX && glideY && !prefersReduced) {
        glideX(x);
        glideY(y);
      } else {
        spotPos.x = x;
        spotPos.y = y;
        setSpotVars();
      }
      finale.style.setProperty('--spot-opacity', '1');
    }

    function dimSpotlight() {
      finale.style.setProperty('--spot-opacity', '0');
    }

    stage.addEventListener('pointermove', function (e) { updateSpotlight(e.clientX, e.clientY); }, { passive: true });
    stage.addEventListener('pointerleave', dimSpotlight);

    var sCtx = sparksCanvas.getContext('2d');
    var ghosts = [];
    var ghostRAF = null;

    function resizeGhosts() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var rect = stage.getBoundingClientRect();
      sparksCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
      sparksCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
      if (sCtx) sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resizeGhosts();
    window.addEventListener('resize', resizeGhosts, { passive: true });

    function drawCuteGhost(ctx, size, auraColor, wavePhase) {
      var r = size * 0.54;
      var h = size * 0.92;
      ctx.shadowBlur = 16;
      ctx.shadowColor = auraColor;

      ctx.beginPath();
      ctx.arc(0, -h * 0.14, r, Math.PI, 0, false);
      ctx.lineTo(r, h * 0.42);
      var wave = Math.sin(wavePhase) * (size * 0.05);
      ctx.quadraticCurveTo(r * 0.66, h * 0.58 + wave, r * 0.33, h * 0.42);
      ctx.quadraticCurveTo(0, h * 0.28 - wave, -r * 0.33, h * 0.42);
      ctx.quadraticCurveTo(-r * 0.66, h * 0.58 + wave, -r, h * 0.42);
      ctx.closePath();

      var grad = ctx.createRadialGradient(-r * 0.2, -h * 0.35, r * 0.1, 0, 0, r * 1.45);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.75, '#EEF2FF');
      grad.addColorStop(1, 'rgba(218, 228, 255, 0.92)');
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#111113';
      ctx.beginPath();
      ctx.ellipse(-r * 0.30, -h * 0.15, r * 0.13, r * 0.17, 0, 0, Math.PI * 2);
      ctx.ellipse(r * 0.30, -h * 0.15, r * 0.13, r * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-r * 0.34, -h * 0.20, r * 0.045, 0, Math.PI * 2);
      ctx.arc(r * 0.26, -h * 0.20, r * 0.045, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#111113';
      ctx.beginPath();
      ctx.ellipse(0, h * 0.05, r * 0.14, r * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 100, 118, 0.42)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.52, 0, r * 0.12, r * 0.07, 0, 0, Math.PI * 2);
      ctx.ellipse(r * 0.52, 0, r * 0.12, r * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    function spawnGhosts(ox, oy) {
      if (!sCtx || prefersReduced) return;
      var aura = TINTS[tintIdx].hex;
      var count = 3 + Math.floor(Math.random() * 2);
      for (var i = 0; i < count; i++) {
        var spread = (i - (count - 1) / 2) * (34 + Math.random() * 14);
        ghosts.push({
          x: ox + spread,
          baseX: ox + spread,
          y: oy + (Math.random() - 0.5) * 14,
          vy: -(0.85 + Math.random() * 0.65),
          swayAmp: 12 + Math.random() * 12,
          swayFreq: 0.045 + Math.random() * 0.025,
          phase: Math.random() * Math.PI * 2,
          size: 26 + Math.random() * 12,
          age: -i * 6,
          life: 95 + Math.random() * 35,
          aura: aura
        });
      }
      if (ghosts.length > 24) ghosts.splice(0, ghosts.length - 24);
      if (!ghostRAF) ghostRAF = requestAnimationFrame(renderGhosts);
    }

    function renderGhosts() {
      var rect = stage.getBoundingClientRect();
      sCtx.clearRect(0, 0, rect.width, rect.height);
      for (var i = ghosts.length - 1; i >= 0; i--) {
        var g = ghosts[i];
        g.age += 1;
        if (g.age < 0) continue;
        var progress = g.age / g.life;
        if (progress >= 1) { ghosts.splice(i, 1); continue; }

        var fadeIn = Math.min(1, progress / 0.16);
        var fadeOut = progress > 0.68 ? Math.max(0, 1 - (progress - 0.68) / 0.32) : 1;
        var alpha = fadeIn * fadeOut;
        var scale = 0.45 + 0.55 * Math.min(1, progress / 0.18) + Math.sin(g.age * 0.08) * 0.04;

        g.y += g.vy;
        g.x = g.baseX + Math.sin(g.age * g.swayFreq + g.phase) * g.swayAmp;
        var tilt = Math.cos(g.age * g.swayFreq + g.phase) * 0.14;

        sCtx.save();
        sCtx.globalAlpha = Math.max(0, alpha);
        sCtx.translate(g.x, g.y);
        sCtx.rotate(tilt);
        sCtx.scale(scale, scale);
        drawCuteGhost(sCtx, g.size, g.aura, g.age * 0.18 + g.phase);
        sCtx.restore();
      }
      if (ghosts.length > 0) ghostRAF = requestAnimationFrame(renderGhosts);
      else { sCtx.clearRect(0, 0, rect.width, rect.height); ghostRAF = null; }
    }

    function triggerPulse(clientX, clientY) {
      var rect = stage.getBoundingClientRect();
      var lx = clientX !== undefined ? clientX - rect.left : rect.width * 0.5;
      var ly = clientY !== undefined ? clientY - rect.top : rect.height * 0.45;

      tintIdx = (tintIdx + 1) % TINTS.length;
      applyTint();
      updateSpotlight(rect.left + lx, rect.top + ly);

      if (window.gsap && !prefersReduced) {
        var originIdx = 2;
        var minDist = Infinity;
        baseChars.forEach(function (ch, idx) {
          var r = ch.getBoundingClientRect();
          var d = Math.abs((r.left + r.width / 2) - (rect.left + lx));
          if (d < minDist) { minDist = d; originIdx = idx; }
        });
        [baseChars, litChars].forEach(function (group) {
          window.gsap.killTweensOf(group);
          window.gsap.fromTo(group,
            { scaleY: 0.76, scaleX: 1.15, y: 12, rotation: function (i) { return (i - originIdx) * 2.4; } },
            { scaleY: 1, scaleX: 1, y: 0, rotation: 0, duration: 1.05, ease: 'elastic.out(1.22, 0.32)', stagger: { each: 0.045, from: originIdx } }
          );
        });
      }
      spawnGhosts(lx, ly);
      SFX.ghostPop();
    }

    stage.addEventListener('click', function (e) { triggerPulse(e.clientX, e.clientY); });
    stage.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); triggerPulse(); }
    });
  })();
})();
