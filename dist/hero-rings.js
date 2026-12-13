/* 이 파일은 11차 홈 시안의 그림 스크립트(proto-round11-main-home/media/hero-rings/hero-rings.js)를 그대로 옮긴 것이다.
   사용자가 확정한 그림이라 모양과 색을 바꾸지 않았다. 색 가운데 바탕·글자·메인 색은 tokens.css와 같은 값이고,
   겹의 흐린 선(faint)과 청록 장면의 보조 색은 이 그림에만 있는 값이다. 홈(home.js)이 불러 쓴다. */
/* 보이스랩 홈 첫 화면 애니메이션 2차: 겹 (초안, 2026-12-07)
   한 곡이 한 바퀴이고 연습이 나이테처럼 쌓인다는 그림이다. 장면 하나는 3초, 장면마다 배경색이 바뀐다.
     장면 0 "한 곡을 부르고"   어두운 배경. 원 한 바퀴가 그려진다. 끝무렵 한 구간이 떨린다.
     장면 1 "아쉬운 소절만"   밝은 배경(기기가 어두운 설정이면 짙은 회색). 떨린 구간만 남고 나머지가 흐려지며 그 구간으로 크게 다가간다.
     장면 2 "다시 불러요"     청록 배경(사용자 선택, 2026-12-07). 그 구간만 바깥에 세 겹 다시 그리고, 마지막 겹이 고르게 맞는다.
   배경은 원 모양으로 번지며 바뀐다. 글자 없음, 라이브러리 없음, 캔버스 하나.

   쓰는 법
     var hero = VoicelabHero2.mount(틀, { still: 움직임을_줄일지 });
     hero.setScene(k);          // 장면이 바뀔 때마다 k = 0, 1, 2
     hero.tone(k);              // 그 장면 위에 얹을 글자의 밝기: 'dark'(어두운 배경, 흰 글자) 또는 'light'(밝은 배경, 검은 글자)
   옵션: still, scene(처음 장면), freeze(초. 그 시각에 세워 둔다, 확인용), palettes(장면 셋의 배경 이름. 기본 ['dark','light','teal'])
   기기가 어두운 설정이면 둘째 장면도 어둡게 한다(사용자 요청, 2026-12-07): palettes에 VoicelabHero2.darkPalettes(['dark','dim','teal'])를 준다. */
(function (root) {
  'use strict';
  var PAL = {
    dark: { bg: '#101010', ink: '#f2f2f2', soft: '#565656', faint: '#232323', hit: '#3ab0a2', tone: 'dark' },
    light: { bg: '#f6f6f6', ink: '#161616', soft: '#b0b0b0', faint: '#e3e3e3', hit: '#1f8f82', tone: 'light' },
    // 기기가 어두운 설정일 때 밝은 배경 대신 쓰는 둘째 장면(어두운 버전의 "떠 있는 면" 색). 첫 장면의 검정과 달라야 번지는 것이 보인다
    dim: { bg: '#1c1c1c', ink: '#f2f2f2', soft: '#565656', faint: '#2e2e2e', hit: '#3ab0a2', tone: 'dark' },
    teal: { bg: '#1f8f82', ink: '#f6f6f6', soft: '#8cc7c0', faint: '#3a9d91', hit: '#101010', tone: 'dark' }
  };
  var DUR = 3, WIPE = 0.55, TAU = Math.PI * 2;
  var G = 0.053;                 // 겹 사이 간격(원 반지름이 1)
  var A0 = -1.25, A1 = 0.05;     // 떨리는 구간(오른쪽 위)
  var AM = (A0 + A1) / 2, START = 0.35, AMP = 0.026;

  var clamp = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
  var seg = function (t, a, b) { return clamp((t - a) / (b - a)); };
  var eio = function (v) { return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2; };
  var eout = function (v) { return 1 - Math.pow(1 - v, 3); };
  var lerp = function (a, b, v) { return a + (b - a) * v; };
  var now = function () { return (root.performance && performance.now) ? performance.now() : Date.now(); };
  var hex = function (c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; };
  var mix = function (a, b, v) { a = hex(a); b = hex(b); return 'rgb(' + Math.round(lerp(a[0], b[0], v)) + ',' + Math.round(lerp(a[1], b[1], v)) + ',' + Math.round(lerp(a[2], b[2], v)) + ')'; };
  var rgba = function (c, a) { c = hex(c); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; };
  // 늘 같은 모양의 고르지 않은 떨림
  var shake = function (a, k) { return Math.sin(a * 23 + k) * 0.55 + Math.sin(a * 41 + k * 1.7) * 0.3 + Math.sin(a * 67 + k * 0.6) * 0.15; };
  var bell = function (a) { var v = (a - A0) / (A1 - A0); return v <= 0 || v >= 1 ? 0 : Math.pow(Math.sin(v * Math.PI), 0.55); };
  var wrap = function (a) { return ((a + Math.PI) % TAU + TAU) % TAU - Math.PI; };

  // 장면 k의 t초 모습
  function state(k, t) {
    var s = { draw: 1, dim: 0, zoom: 0, ghost: 0, r: [0, 0, 0], push: 1, ripple: 2, t: t + k * DUR };
    if (k === 0) { s.draw = eio(seg(t, 0.1, 2.45)); s.push = lerp(0.92, 1, eout(seg(t, 0, DUR))); s.ripple = seg(t, 0.05, 1.5); }
    if (k === 1) { s.dim = eio(seg(t, 0.1, 0.7)); s.zoom = eio(seg(t, 0.35, 2.1)); }
    if (k === 2) {
      s.dim = 1; s.ghost = eio(seg(t, 0, 0.4));
      s.r = [eio(seg(t, 0.3, 0.95)), eio(seg(t, 0.9, 1.5)), eio(seg(t, 1.45, 2.1))];
      s.zoom = 1 - eio(seg(t, 1.7, 2.9));
    }
    return s;
  }

  // 화면 위의 자리: 넓게 볼 때와 떨린 구간으로 다가갔을 때를 섞는다
  function camera(w, h, st) {
    var phone = w < 520, mx = Math.cos(AM), my = Math.sin(AM);
    var Sw = (phone ? w * 0.34 : h * 0.36) * st.push, Sc = phone ? w * 1.0 : h * 0.8;
    var cwx = phone ? w * 0.5 : w * 0.72, cwy = phone ? h * 0.29 : h * 0.42;
    var S = Sw * Math.pow(Sc / Sw, st.zoom);
    var fx = lerp(cwx + Sw * mx, w * (phone ? 0.55 : 0.74), st.zoom), fy = lerp(cwy + Sw * my, h * (phone ? 0.26 : 0.36), st.zoom);
    return { S: S, x: fx - S * mx, y: fy - S * my, fx: fx, fy: fy, k: S / Sw, phone: phone };
  }

  function paint(ctx, w, h, st, pal) {
    var cam = camera(w, h, st), S = cam.S, cx = cam.x, cy = cam.y, i;
    var lw = (cam.phone ? 2.5 : 3) * (1 + 0.55 * (cam.k - 1)), thin = (cam.phone ? 1.25 : 1.5) * Math.sqrt(cam.k);
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    function arc(r, from, to, wob, k) {
      if (to <= from) return;
      ctx.beginPath();
      if (!wob) { ctx.arc(cx, cy, r * S, from, to); ctx.stroke(); return; }
      for (var j = 0, n = Math.max(2, Math.ceil((to - from) * 70 * Math.sqrt(cam.k))); j <= n; j++) {
        var a = from + (to - from) * j / n, wa = wrap(a), rr = (r + (wob ? wob * shake(wa, k) * bell(wa) : 0)) * S;
        if (j) ctx.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a)); else ctx.moveTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
      }
      ctx.stroke();
    }
    function head(r, a, wob, k, color) {
      var wa = wrap(a), rr = (r + (wob ? wob * shake(wa, k) * bell(wa) : 0)) * S;
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx + rr * Math.cos(a), cy + rr * Math.sin(a), lw * 1.9, 0, TAU); ctx.fill();
    }

    // 아직 없는 겹의 자리(바깥)와 지난 연습의 겹(안). 안쪽 겹은 부르기 시작할 때 한 번 물결친다
    ctx.strokeStyle = pal.faint; ctx.lineWidth = Math.max(1, thin * 0.7);
    for (i = 5; i <= 34; i++) arc(1 + G * i, 0, TAU);
    ctx.strokeStyle = pal.soft; ctx.lineWidth = thin;
    for (i = 1; i <= 9; i++) { var d = st.ripple * 13 - 2 - (9 - i); arc(1 - G * i + G * 0.55 * Math.exp(-d * d / 1.6), 0, TAU); }

    // 이번에 부른 한 바퀴
    var end = START + TAU * st.draw, k1 = 1 + st.t * 1.3, s0 = A0 + TAU, s1 = A1 + TAU;
    ctx.lineWidth = lw;
    ctx.strokeStyle = mix(pal.ink, pal.soft, st.dim);
    arc(1, START, Math.min(end, s0)); arc(1, s1, end);
    ctx.strokeStyle = mix(pal.ink, pal.soft, st.ghost);
    arc(1, s0, Math.min(end, s1), AMP, k1);
    if (st.draw > 0 && st.draw < 1) head(1, end, AMP, k1, pal.ink);

    // 그 구간만 다시: 한 겹씩 바깥에, 갈수록 고르게
    for (i = 0; i < 3; i++) {
      var p = st.r[i], wob = [AMP * 0.55, AMP * 0.22, 0][i], color = i === 2 ? pal.hit : pal.ink;
      if (p <= 0) continue;
      ctx.strokeStyle = color; ctx.lineWidth = i === 2 ? lw * 1.35 : lw;
      arc(1 + G * (i + 1), A0, lerp(A0, A1, p), wob, 5 + i * 4);
      if (p < 1) head(1 + G * (i + 1), lerp(A0, A1, p), wob, 5 + i * 4, color);
    }

    // 글자가 놓이는 아래쪽은 배경색으로 가라앉힌다
    var g = ctx.createLinearGradient(0, h * 0.5, 0, h * 0.8);
    g.addColorStop(0, rgba(pal.bg, 0)); g.addColorStop(1, rgba(pal.bg, 0.92));
    ctx.fillStyle = g; ctx.fillRect(0, h * 0.5, w, h * 0.5);
  }

  function mount(el, opt) {
    opt = opt || {};
    var names = opt.palettes || ['dark', 'light', 'teal'], pals = names.map(function (n) { return PAL[n] || PAL.dark; });
    var cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    el.insertBefore(cv, el.firstChild);
    var w = 0, h = 0, dpr = 1, cur = opt.scene || 0, prev = (cur + 2) % 3, cont = cur !== 0, first = opt.freeze == null, t0 = now(), raf = 0, ro = null;
    var fixed = opt.still || opt.freeze != null;

    function frame() {
      raf = 0;
      if (!w || !h) return;
      var t = opt.still ? DUR : opt.freeze != null ? opt.freeze : (now() - t0) / 1000, tt = Math.min(t, DUR);
      var st = state(cur, tt), pal = pals[cur], ppal = pals[prev];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!opt.still && !first && t < WIPE && (ppal !== pal || !cont)) {
        // 원 모양으로 번지며 바뀐다: 이어지는 장면은 떨린 구간에서, 처음으로 돌아갈 때는 원의 가운데에서
        var cam = camera(w, h, st), ox = cont ? cam.fx : cam.x, oy = cont ? cam.fy : cam.y;
        var far = Math.sqrt(Math.pow(Math.max(ox, w - ox), 2) + Math.pow(Math.max(oy, h - oy), 2));
        paint(ctx, w, h, cont ? st : state(prev, DUR), ppal);
        ctx.save(); ctx.beginPath(); ctx.arc(ox, oy, far * eio(t / WIPE), 0, TAU); ctx.clip();
        paint(ctx, w, h, st, pal);
        ctx.restore();
      } else paint(ctx, w, h, st, pal);
      if (!fixed && t < DUR + 0.05) raf = requestAnimationFrame(frame);
    }
    function size() {
      var r = el.getBoundingClientRect();
      dpr = Math.min(root.devicePixelRatio || 1, 2); w = r.width; h = r.height;
      cv.width = Math.max(1, Math.round(w * dpr)); cv.height = Math.max(1, Math.round(h * dpr));
      if (raf) cancelAnimationFrame(raf);
      frame();
    }
    function setScene(k) {
      k = ((k % 3) + 3) % 3;
      prev = cur; cur = k; cont = k === prev + 1; first = false;
      t0 = now();
      if (!raf) frame();
    }
    if (root.ResizeObserver) { ro = new ResizeObserver(size); ro.observe(el); } else root.addEventListener('resize', size);
    size();
    return {
      canvas: cv, setScene: setScene,
      tone: function (k) { return pals[((k % 3) + 3) % 3].tone; },
      destroy: function () { if (raf) cancelAnimationFrame(raf); if (ro) ro.disconnect(); else root.removeEventListener('resize', size); cv.remove(); }
    };
  }

  root.VoicelabHero2 = { mount: mount, sceneSeconds: DUR, darkPalettes: ['dark', 'dim', 'teal'] };
})(window);
