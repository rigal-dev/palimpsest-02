/**
 * Palimpsest 02 — Layered 0.5px Single-Line Sculpture Busts
 *
 * Loads and overlays all 288 aligned sculptures from five open-access museums:
 * Rijksmuseum, V&A, National Gallery of Art, The Met, and Cleveland Museum of Art.
 *
 * Renders on a HiDPI HTML5 <canvas> using pre-compiled Path2D geometry for
 * sustained 60fps interaction across all 288 busts:
 *   - 0.5px crisp screen-space hairlines at every zoom level (50%–600%)
 *   - Smooth retargetable 800ms easeInOutCubic alignment transitions (Vortex-inspired)
 *   - Smooth element visibility fades (Outline, Eyes, Nose at 50% weight, Mouth)
 *   - Demand-driven RAF loop (0% idle CPU once settled)
 */

const LOGICAL_W = 1000;
const LOGICAL_H = 1240;
const LOGICAL_CX = LOGICAL_W * 0.5;
const LOGICAL_CY = LOGICAL_H * 0.5;

const TRANSITION_MS = 800;
const LAYER_FADE_MS = 220;
const THEME_FADE_MS = 260;
const ZOOM_TWEEN_MS = 140;
const REVEAL_SPAN_MS = 900;
const REVEAL_FADE_MS = 240;

const STROKE_PX = 0.5;
const NOSE_WEIGHT = 0.5;

const LIGHT_INK = [29, 26, 23];
const DARK_INK = [235, 227, 213];

const ALIGN_MODES = ["eyes", "nose", "mouth", "head", "top", "base"];
const LAYER_KEYS = ["outline", "eyes", "nose", "mouth"];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

const el = {
  surface: document.getElementById("canvas-surface"),
  canvas: document.getElementById("palimpsest-canvas"),
  alignControls: document.getElementById("align-controls"),
  layerControls: document.getElementById("layer-controls"),
  btnTheme: document.getElementById("btn-theme"),
  btnZoomIn: document.getElementById("btn-zoom-in"),
  btnZoomOut: document.getElementById("btn-zoom-out"),
  btnZoomReset: document.getElementById("btn-zoom-reset"),
};

const ctx = el.canvas.getContext("2d", { alpha: true });

/* --------------------------------------------------------------------------
   Viewport & HiDPI Canvas Sizing
   -------------------------------------------------------------------------- */

let vw = window.innerWidth;
let vh = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);
let baseScale = 1;

function resizeCanvas() {
  vw = window.innerWidth;
  vh = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);

  const pw = Math.max(1, Math.round(vw * dpr));
  const ph = Math.max(1, Math.round(vh * dpr));
  if (el.canvas.width !== pw || el.canvas.height !== ph) {
    el.canvas.width = pw;
    el.canvas.height = ph;
  }

  const isMobile = vw <= 720;
  const maxBoxH = isMobile ? Math.min(vh * 0.72, 660) : Math.min(vh * 0.84, 820);
  const maxBoxW = isMobile ? vw * 0.96 : vw * 0.92;
  baseScale = Math.min(maxBoxH / LOGICAL_H, maxBoxW / LOGICAL_W);

  applyZoomClamp();
  requestRender();
}

window.addEventListener("resize", resizeCanvas);

/* --------------------------------------------------------------------------
   Dataset, Pre-Compiled Path2D Slots & Demand-Driven Render Loop
   -------------------------------------------------------------------------- */

let slots = [];
let baseAlpha = 0.055;
let activeAlign = "eyes";

let alignAnimating = false;
let alignStart = -Infinity;

let revealActive = false;
let revealOrigin = -Infinity;

const visibleLayers = {
  outline: true,
  eyes: false,
  nose: false,
  mouth: false,
};

const layerTweens = {
  outline: { cur: 1, from: 1, to: 1, start: -Infinity, active: false },
  eyes: { cur: 0, from: 0, to: 0, start: -Infinity, active: false },
  nose: { cur: 0, from: 0, to: 0, start: -Infinity, active: false },
  mouth: { cur: 0, from: 0, to: 0, start: -Infinity, active: false },
};

let rafId = null;

function shuffleCopy(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getAlignTransform(item, mode) {
  if (mode === "eyes" || !item.al || !item.al[mode]) {
    return [0, 0, 1];
  }
  return item.al[mode];
}

function targetOpacityForCount(count) {
  return Number(Math.max(0.052, Math.min(0.14, 15.8 / Math.max(count, 40))).toFixed(4));
}

function buildIrisPath(il, ir) {
  const p = new Path2D();
  let added = false;
  for (const iris of [il, ir]) {
    if (Array.isArray(iris) && iris.length >= 3) {
      const [cx, cy, r] = iris;
      p.moveTo(cx + r, cy);
      p.arc(cx, cy, r, 0, Math.PI * 2);
      added = true;
    }
  }
  return added ? p : null;
}

function compileSlots(items) {
  const shuffled = shuffleCopy(items);
  const count = shuffled.length;
  baseAlpha = targetOpacityForCount(count);

  const now = performance.now();
  revealOrigin = now;
  revealActive = true;

  const staggerStep = count > 1 ? REVEAL_SPAN_MS / (count - 1) : 0;

  slots = shuffled.map((item, idx) => {
    const [tx, ty, s] = getAlignTransform(item, activeAlign);
    return {
      item,
      outlinePath: item.o ? new Path2D(item.o) : null,
      irisPath: buildIrisPath(item.il, item.ir),
      nosePath: item.n ? new Path2D(item.n) : null,
      mouthPath: item.m ? new Path2D(item.m) : null,
      curTx: tx,
      curTy: ty,
      curS: s,
      fromTx: tx,
      fromTy: ty,
      fromS: s,
      toTx: tx,
      toTy: ty,
      toS: s,
      revealDelay: idx * staggerStep,
      fade: 0,
      // Per-frame cached affine values
      _a: 1,
      _e: 0,
      _f: 0,
      _lw: 0.5,
    };
  });

  el.canvas.dataset.count = String(count);
  el.canvas.dataset.align = activeAlign;
  requestRender();
}

function requestRender() {
  if (rafId === null) {
    rafId = requestAnimationFrame(renderFrame);
  }
}

function renderFrame(now) {
  rafId = null;
  const t0 = performance.now();
  let needsMore = false;

  // 1. Update theme ink transition
  if (themeTween.active) {
    const rawT = clamp01((now - themeTween.start) / THEME_FADE_MS);
    themeTween.cur = lerp(themeTween.from, themeTween.to, easeOutCubic(rawT));
    if (rawT < 1) {
      needsMore = true;
    } else {
      themeTween.cur = themeTween.to;
      themeTween.active = false;
    }
  }

  // 2. Update zoom & pan transition (button / keyboard smooth zoom)
  if (zoomTween.active) {
    const rawT = clamp01((now - zoomTween.start) / ZOOM_TWEEN_MS);
    const e = easeOutCubic(rawT);
    curZoom = lerp(zoomTween.fromZoom, zoom, e);
    curPanX = lerp(zoomTween.fromPanX, panX, e);
    curPanY = lerp(zoomTween.fromPanY, panY, e);
    if (rawT < 1) {
      needsMore = true;
    } else {
      curZoom = zoom;
      curPanX = panX;
      curPanY = panY;
      zoomTween.active = false;
    }
  }

  // 3. Update layer visibility fades
  for (let i = 0; i < LAYER_KEYS.length; i++) {
    const lt = layerTweens[LAYER_KEYS[i]];
    if (lt.active) {
      const rawT = clamp01((now - lt.start) / LAYER_FADE_MS);
      lt.cur = lerp(lt.from, lt.to, easeOutCubic(rawT));
      if (rawT < 1) {
        needsMore = true;
      } else {
        lt.cur = lt.to;
        lt.active = false;
      }
    }
  }

  // 4. Update alignment transition (Vortex-inspired 800ms easeInOutCubic)
  if (alignAnimating) {
    const rawT = clamp01((now - alignStart) / TRANSITION_MS);
    const e = easeInOutCubic(rawT);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      slot.curTx = lerp(slot.fromTx, slot.toTx, e);
      slot.curTy = lerp(slot.fromTy, slot.toTy, e);
      slot.curS = lerp(slot.fromS, slot.toS, e);
    }
    if (rawT < 1) {
      needsMore = true;
    } else {
      alignAnimating = false;
    }
  }

  // 5. Update initial progressive entrance fade
  if (revealActive) {
    let stillRevealing = false;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const elapsed = now - revealOrigin - slot.revealDelay;
      if (elapsed <= 0) {
        slot.fade = 0;
        stillRevealing = true;
      } else if (elapsed < REVEAL_FADE_MS) {
        slot.fade = easeOutCubic(elapsed / REVEAL_FADE_MS);
        stillRevealing = true;
      } else {
        slot.fade = 1;
      }
    }
    revealActive = stillRevealing;
    if (stillRevealing) needsMore = true;
  }

  // 6. Clear canvas & compute shared transform constants
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);

  if (slots.length > 0) {
    const tm = themeTween.cur;
    const r = Math.round(lerp(LIGHT_INK[0], DARK_INK[0], tm));
    const g = Math.round(lerp(LIGHT_INK[1], DARK_INK[1], tm));
    const b = Math.round(lerp(LIGHT_INK[2], DARK_INK[2], tm));
    ctx.strokeStyle = `rgb(${r},${g},${b})`;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const viewScale = baseScale * curZoom;
    const originX = vw * 0.5 + curPanX - LOGICAL_CX * viewScale;
    const originY = vh * 0.5 + curPanY - LOGICAL_CY * viewScale;
    const viewScaleDpr = viewScale * dpr;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const totalScale = viewScale * slot.curS;
      slot._a = viewScaleDpr * slot.curS;
      slot._e = (originX + slot.curTx * viewScale) * dpr;
      slot._f = (originY + slot.curTy * viewScale) * dpr;
      slot._lw = STROKE_PX / totalScale;
    }

    // 4 commutative layer passes minimize globalAlpha state switches once revealed
    drawLayerPass("outlinePath", baseAlpha * layerTweens.outline.cur);
    drawLayerPass("irisPath", baseAlpha * layerTweens.eyes.cur);
    drawLayerPass("nosePath", baseAlpha * NOSE_WEIGHT * layerTweens.nose.cur);
    drawLayerPass("mouthPath", baseAlpha * layerTweens.mouth.cur);
  }

  const renderMs = performance.now() - t0;
  el.canvas.dataset.renderMs = renderMs.toFixed(1);

  if (needsMore) {
    rafId = requestAnimationFrame(renderFrame);
  }
}

function drawLayerPass(pathProp, layerAlpha) {
  if (layerAlpha <= 0.0005) return;

  if (!revealActive) {
    ctx.globalAlpha = layerAlpha;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const path = slot[pathProp];
      if (!path) continue;
      ctx.setTransform(slot._a, 0, 0, slot._a, slot._e, slot._f);
      ctx.lineWidth = slot._lw;
      ctx.stroke(path);
    }
    return;
  }

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (slot.fade <= 0.001) continue;
    const path = slot[pathProp];
    if (!path) continue;
    ctx.globalAlpha = layerAlpha * slot.fade;
    ctx.setTransform(slot._a, 0, 0, slot._a, slot._e, slot._f);
    ctx.lineWidth = slot._lw;
    ctx.stroke(path);
  }
}

/* --------------------------------------------------------------------------
   Smooth Retargetable Alignment Transition (borrowed from Vortex)
   -------------------------------------------------------------------------- */

function updateAlignButtonsUi() {
  if (!el.alignControls) return;
  el.alignControls.querySelectorAll("[data-align]").forEach((btn) => {
    const active = btn.dataset.align === activeAlign;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

function transitionToAlignment(mode) {
  if (!ALIGN_MODES.includes(mode) || mode === activeAlign) return;
  activeAlign = mode;
  el.canvas.dataset.align = mode;
  updateAlignButtonsUi();

  const now = performance.now();
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const [tx, ty, s] = getAlignTransform(slot.item, mode);
    slot.fromTx = slot.curTx;
    slot.fromTy = slot.curTy;
    slot.fromS = slot.curS;
    slot.toTx = tx;
    slot.toTy = ty;
    slot.toS = s;
  }
  alignStart = now;
  alignAnimating = true;
  requestRender();
}

/* --------------------------------------------------------------------------
   Element Visibility Toggles (Outline, Eyes, Nose, Mouth)
   -------------------------------------------------------------------------- */

function updateLayerButtonsUi() {
  if (!el.layerControls) return;
  el.layerControls.querySelectorAll("[data-layer]").forEach((btn) => {
    const key = btn.dataset.layer;
    const isOn = Boolean(visibleLayers[key]);
    btn.classList.toggle("is-on", isOn);
    btn.setAttribute("aria-pressed", String(isOn));
  });
}

function toggleLayerElement(key) {
  if (!(key in visibleLayers)) return;
  visibleLayers[key] = !visibleLayers[key];
  const lt = layerTweens[key];
  lt.from = lt.cur;
  lt.to = visibleLayers[key] ? 1 : 0;
  lt.start = performance.now();
  lt.active = true;
  updateLayerButtonsUi();
  requestRender();
}

/* --------------------------------------------------------------------------
   Zoom & Pan (Mouse Wheel, Pinch, Drag, Keyboard — never reloads image)
   -------------------------------------------------------------------------- */

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 6.0;
const ZOOM_STEP = 1.25;

let zoom = 1;
let panX = 0;
let panY = 0;
let curZoom = 1;
let curPanX = 0;
let curPanY = 0;

const zoomTween = {
  active: false,
  start: -Infinity,
  fromZoom: 1,
  fromPanX: 0,
  fromPanY: 0,
};

const activePointers = new Map();
let dragState = null;
let pinchState = null;

function clampZoom(z) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

function clampPan(x, y, z) {
  if (z <= 1) return { x: 0, y: 0 };
  const maxX = vw * 0.48 * (z - 1);
  const maxY = vh * 0.48 * (z - 1);
  return {
    x: Math.min(maxX, Math.max(-maxX, x)),
    y: Math.min(maxY, Math.max(-maxY, y)),
  };
}

function applyZoomClamp() {
  const clamped = clampPan(panX, panY, zoom);
  panX = clamped.x;
  panY = clamped.y;
  if (!zoomTween.active) {
    curPanX = panX;
    curPanY = panY;
  }
}

function updateZoomUi() {
  el.surface.classList.toggle("is-zoomed", zoom > 1.01);
  if (el.btnZoomReset) {
    el.btnZoomReset.textContent = `${Math.round(zoom * 100)}%`;
  }
}

function commitView(immediate) {
  const clamped = clampPan(panX, panY, zoom);
  panX = clamped.x;
  panY = clamped.y;

  if (immediate) {
    zoomTween.active = false;
    curZoom = zoom;
    curPanX = panX;
    curPanY = panY;
  } else {
    zoomTween.fromZoom = curZoom;
    zoomTween.fromPanX = curPanX;
    zoomTween.fromPanY = curPanY;
    zoomTween.start = performance.now();
    zoomTween.active = true;
  }

  updateZoomUi();
  requestRender();
}

function zoomAt(nextZoom, clientX = null, clientY = null, immediate = false) {
  const clamped = clampZoom(nextZoom);
  if (clamped === zoom) return;

  if (clientX !== null && clientY !== null) {
    const rect = el.surface.getBoundingClientRect();
    const mx = clientX - (rect.left + rect.width / 2);
    const my = clientY - (rect.top + rect.height / 2);
    const ratio = clamped / zoom;
    panX = mx - (mx - panX) * ratio;
    panY = my - (my - panY) * ratio;
  } else {
    const ratio = clamped / zoom;
    panX *= ratio;
    panY *= ratio;
  }

  zoom = clamped;
  commitView(immediate);
}

function resetZoom() {
  zoom = 1;
  panX = 0;
  panY = 0;
  commitView(false);
}

el.surface.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const sensitivity = e.ctrlKey ? 0.01 : 0.0022;
    const factor = Math.exp(-e.deltaY * sensitivity);
    zoomAt(zoom * factor, e.clientX, e.clientY, true);
  },
  { passive: false }
);

el.surface.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 && e.pointerType === "mouse") return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    const dx = pts[0].x - pts[1].x;
    const dy = pts[0].y - pts[1].y;
    pinchState = {
      startDist: Math.hypot(dx, dy) || 1,
      startZoom: zoom,
    };
    dragState = null;
    el.surface.classList.add("is-panning");
    return;
  }

  if (zoom > 1.01) {
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: panX,
      startPanY: panY,
      moved: false,
    };
  }
});

el.surface.addEventListener("pointermove", (e) => {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pinchState && activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
    const midX = (pts[0].x + pts[1].x) / 2;
    const midY = (pts[0].y + pts[1].y) / 2;
    zoomAt(pinchState.startZoom * (dist / pinchState.startDist), midX, midY, true);
    return;
  }

  if (dragState && dragState.pointerId === e.pointerId) {
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) > 5) {
      dragState.moved = true;
      el.surface.classList.add("is-panning");
      try {
        el.surface.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures
      }
    }
    if (dragState.moved) {
      panX = dragState.startPanX + dx;
      panY = dragState.startPanY + dy;
      commitView(true);
    }
  }
});

function endPointer(e) {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchState = null;
  if (dragState && dragState.pointerId === e.pointerId) {
    dragState = null;
  }
  if (activePointers.size === 0) {
    el.surface.classList.remove("is-panning");
  }
}

el.surface.addEventListener("pointerup", endPointer);
el.surface.addEventListener("pointercancel", endPointer);

window.addEventListener("keydown", (e) => {
  if (e.code === "Escape") {
    if (zoom !== 1 || panX !== 0 || panY !== 0) {
      resetZoom();
    }
  } else if (e.key === "+" || e.key === "=") {
    e.preventDefault();
    zoomAt(zoom * ZOOM_STEP, null, null, false);
  } else if (e.key === "-" || e.key === "_") {
    e.preventDefault();
    zoomAt(zoom / ZOOM_STEP, null, null, false);
  } else if (e.key === "0") {
    e.preventDefault();
    resetZoom();
  } else if (e.key === "d" || e.key === "D") {
    toggleDarkMode();
  } else if (e.key >= "1" && e.key <= "6") {
    transitionToAlignment(ALIGN_MODES[Number(e.key) - 1]);
  }
});

/* --------------------------------------------------------------------------
   Light & Dark Modes
   -------------------------------------------------------------------------- */

let isDarkMode = false;
try {
  const saved = localStorage.getItem("palimpsest-02-theme");
  if (saved === "dark" || saved === "light") {
    isDarkMode = saved === "dark";
  } else {
    isDarkMode = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  }
} catch {
  isDarkMode = false;
}

const themeTween = {
  cur: isDarkMode ? 1 : 0,
  from: isDarkMode ? 1 : 0,
  to: isDarkMode ? 1 : 0,
  start: -Infinity,
  active: false,
};

function applyDarkMode(animate = false) {
  document.body.classList.toggle("is-dark", isDarkMode);
  if (el.btnTheme) {
    el.btnTheme.classList.toggle("is-dark", isDarkMode);
    el.btnTheme.setAttribute("aria-pressed", String(isDarkMode));
    el.btnTheme.setAttribute(
      "aria-label",
      isDarkMode ? "Dark mode. Switch to light mode." : "Light mode. Switch to dark mode."
    );
    el.btnTheme.title = isDarkMode
      ? "Dark mode — click for light"
      : "Light mode — click for dark";
  }

  const target = isDarkMode ? 1 : 0;
  if (animate) {
    themeTween.from = themeTween.cur;
    themeTween.to = target;
    themeTween.start = performance.now();
    themeTween.active = true;
  } else {
    themeTween.cur = target;
    themeTween.from = target;
    themeTween.to = target;
    themeTween.active = false;
  }
  requestRender();
}

function toggleDarkMode() {
  isDarkMode = !isDarkMode;
  try {
    localStorage.setItem("palimpsest-02-theme", isDarkMode ? "dark" : "light");
  } catch {
    // Ignore storage failures
  }
  applyDarkMode(true);
}

applyDarkMode(false);

/* --------------------------------------------------------------------------
   Control Bindings & Initialization
   -------------------------------------------------------------------------- */

el.alignControls?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-align]");
  if (!btn) return;
  e.stopPropagation();
  transitionToAlignment(btn.dataset.align);
});

el.layerControls?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-layer]");
  if (!btn) return;
  e.stopPropagation();
  toggleLayerElement(btn.dataset.layer);
});

el.btnTheme?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleDarkMode();
});

el.btnZoomIn?.addEventListener("click", (e) => {
  e.stopPropagation();
  zoomAt(zoom * ZOOM_STEP, null, null, false);
});

el.btnZoomOut?.addEventListener("click", (e) => {
  e.stopPropagation();
  zoomAt(zoom / ZOOM_STEP, null, null, false);
});

el.btnZoomReset?.addEventListener("click", (e) => {
  e.stopPropagation();
  resetZoom();
});

async function init() {
  resizeCanvas();
  updateAlignButtonsUi();
  updateLayerButtonsUi();
  updateZoomUi();

  const res = await fetch("./data/busts.json?v=10");
  const dataset = await res.json();
  const items = Array.isArray(dataset.items) ? dataset.items : [];
  compileSlots(items);
}

init();
