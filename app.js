/**
 * Palimpsest 02 — Layered 0.5px Single-Line Sculpture Busts
 *
 * Loads and overlays all 207 aligned sculptures from the Rijksmuseum, V&A,
 * and National Gallery of Art: single-line outer silhouette, circular iris
 * outlines, simplified lower-nose contour, and single lip-parting mouth line.
 *
 * Smoothly transitions between 6 alignment anchors (Eyes, Nose, Mouth, Head,
 * Top, Base) using a retargetable easeInOutCubic tween (inspired by Vortex),
 * and lets viewers show or hide each drawing element independently.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const STAGGER_MS = 8;
const TRANSITION_MS = 800;

const ALIGN_MODES = ["eyes", "nose", "mouth", "head", "top", "base"];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

let allBusts = [];
let activeAlign = "eyes";
let activeSlots = []; // { item, node, curTx, curTy, curS, fromTx, fromTy, fromS, toTx, toTy, toS }

const visibleLayers = {
  outline: true,
  eyes: true,
  nose: true,
  mouth: true,
};

let renderToken = 0;
let stampTimer = null;
let alignRafId = null;
let alignTweenStart = -Infinity;

const el = {
  surface: document.getElementById("canvas-surface"),
  layerStack: document.getElementById("layer-stack"),
  svg: document.getElementById("palimpsest-svg"),
  layersGroup: document.getElementById("bust-layers"),
  alignControls: document.getElementById("align-controls"),
  layerControls: document.getElementById("layer-controls"),
  btnTheme: document.getElementById("btn-theme"),
  btnZoomIn: document.getElementById("btn-zoom-in"),
  btnZoomOut: document.getElementById("btn-zoom-out"),
  btnZoomReset: document.getElementById("btn-zoom-reset"),
};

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

function applySlotTransform(slot, tx, ty, s) {
  slot.curTx = tx;
  slot.curTy = ty;
  slot.curS = s;
  if (Math.abs(tx) < 0.05 && Math.abs(ty) < 0.05 && Math.abs(s - 1) < 0.0005) {
    slot.node.removeAttribute("transform");
  } else {
    slot.node.setAttribute("transform", `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${s.toFixed(4)})`);
  }
}

function createIrisCircle(irisTuple) {
  if (!Array.isArray(irisTuple) || irisTuple.length < 3) return null;
  const circle = document.createElementNS(SVG_NS, "circle");
  circle.setAttribute("class", "bust-iris");
  circle.setAttribute("cx", String(irisTuple[0]));
  circle.setAttribute("cy", String(irisTuple[1]));
  circle.setAttribute("r", String(irisTuple[2]));
  return circle;
}

function createBustSvgGroup(item) {
  const g = document.createElementNS(SVG_NS, "g");
  g.setAttribute("class", "bust-layer");
  g.dataset.bustId = `${item.c}:${item.id}`;
  g.style.opacity = "0";

  const outline = document.createElementNS(SVG_NS, "path");
  outline.setAttribute("class", "bust-outline");
  outline.setAttribute("d", item.o);
  g.appendChild(outline);

  const leftIris = createIrisCircle(item.il);
  const rightIris = createIrisCircle(item.ir);
  if (leftIris) g.appendChild(leftIris);
  if (rightIris) g.appendChild(rightIris);

  if (item.n) {
    const nose = document.createElementNS(SVG_NS, "path");
    nose.setAttribute("class", "bust-nose");
    nose.setAttribute("d", item.n);
    g.appendChild(nose);
  }

  if (item.m) {
    const mouth = document.createElementNS(SVG_NS, "path");
    mouth.setAttribute("class", "bust-mouth");
    mouth.setAttribute("d", item.m);
    g.appendChild(mouth);
  }

  return g;
}

function stopAlignTween() {
  if (alignRafId !== null) {
    cancelAnimationFrame(alignRafId);
    alignRafId = null;
  }
}

function clearLayers() {
  window.clearTimeout(stampTimer);
  stopAlignTween();
  activeSlots = [];
  el.layersGroup.replaceChildren();
}

function targetOpacityForCount(count) {
  return Number(Math.max(0.068, Math.min(0.14, 6.2 / Math.max(count, 40))).toFixed(4));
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
  el.svg.dataset.align = mode;
  updateAlignButtonsUi();

  const now = performance.now();
  for (let i = 0; i < activeSlots.length; i++) {
    const slot = activeSlots[i];
    const [tx, ty, s] = getAlignTransform(slot.item, mode);
    slot.fromTx = slot.curTx;
    slot.fromTy = slot.curTy;
    slot.fromS = slot.curS;
    slot.toTx = tx;
    slot.toTy = ty;
    slot.toS = s;
  }
  alignTweenStart = now;

  if (alignRafId === null) {
    const step = (ts) => {
      const rawT = clamp01((ts - alignTweenStart) / TRANSITION_MS);
      const e = easeInOutCubic(rawT);
      for (let i = 0; i < activeSlots.length; i++) {
        const slot = activeSlots[i];
        const tx = lerp(slot.fromTx, slot.toTx, e);
        const ty = lerp(slot.fromTy, slot.toTy, e);
        const s = lerp(slot.fromS, slot.toS, e);
        applySlotTransform(slot, tx, ty, s);
      }
      if (rawT < 1) {
        alignRafId = requestAnimationFrame(step);
      } else {
        alignRafId = null;
      }
    };
    alignRafId = requestAnimationFrame(step);
  }
}

/* --------------------------------------------------------------------------
   Element Visibility Toggles (Outline, Eyes, Nose, Mouth)
   -------------------------------------------------------------------------- */

function applyLayerVisibility() {
  el.svg.classList.toggle("hide-outline", !visibleLayers.outline);
  el.svg.classList.toggle("hide-eyes", !visibleLayers.eyes);
  el.svg.classList.toggle("hide-nose", !visibleLayers.nose);
  el.svg.classList.toggle("hide-mouth", !visibleLayers.mouth);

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
  applyLayerVisibility();
}

/* --------------------------------------------------------------------------
   Render Every Single Statue (All 207)
   -------------------------------------------------------------------------- */

function renderAllStatues() {
  if (allBusts.length === 0) return;

  renderToken += 1;
  const token = renderToken;
  clearLayers();

  const items = shuffleCopy(allBusts);
  const targetOpacity = targetOpacityForCount(items.length);
  const batchPerTick = 4;

  el.svg.dataset.count = String(items.length);
  el.svg.dataset.align = activeAlign;

  let i = 0;
  const stampNext = () => {
    if (token !== renderToken || i >= items.length) return;
    const chunk = [];
    for (let k = 0; k < batchPerTick && i < items.length; k++) {
      const item = items[i];
      const node = createBustSvgGroup(item);
      const [tx, ty, s] = getAlignTransform(item, activeAlign);
      const slot = {
        item,
        node,
        curTx: tx,
        curTy: ty,
        curS: s,
        fromTx: tx,
        fromTy: ty,
        fromS: s,
        toTx: tx,
        toTy: ty,
        toS: s,
      };
      applySlotTransform(slot, tx, ty, s);
      activeSlots.push(slot);
      el.layersGroup.appendChild(node);
      chunk.push(node);
      i += 1;
    }
    requestAnimationFrame(() => {
      if (token !== renderToken) return;
      for (const node of chunk) {
        node.style.opacity = String(targetOpacity);
      }
    });
    if (i < items.length) {
      stampTimer = window.setTimeout(stampNext, STAGGER_MS);
    }
  };

  stampNext();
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
let wheelResetTimer = null;
const activePointers = new Map();
let dragState = null;
let pinchState = null;

function clampZoom(z) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

function clampPan(x, y, z) {
  if (z <= 1) return { x: 0, y: 0 };
  const maxX = window.innerWidth * 0.48 * (z - 1);
  const maxY = window.innerHeight * 0.48 * (z - 1);
  return {
    x: Math.min(maxX, Math.max(-maxX, x)),
    y: Math.min(maxY, Math.max(-maxY, y)),
  };
}

function applyTransform() {
  const clamped = clampPan(panX, panY, zoom);
  panX = clamped.x;
  panY = clamped.y;
  el.layerStack.style.setProperty("--zoom", zoom.toFixed(4));
  el.layerStack.style.setProperty("--pan-x", `${panX.toFixed(1)}px`);
  el.layerStack.style.setProperty("--pan-y", `${panY.toFixed(1)}px`);
  el.surface.classList.toggle("is-zoomed", zoom > 1.01);
  if (el.btnZoomReset) {
    el.btnZoomReset.textContent = `${Math.round(zoom * 100)}%`;
  }
}

function zoomAt(nextZoom, clientX = null, clientY = null) {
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
  applyTransform();
}

function resetZoom() {
  zoom = 1;
  panX = 0;
  panY = 0;
  applyTransform();
}

el.surface.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    el.surface.classList.add("is-wheeling");
    window.clearTimeout(wheelResetTimer);
    wheelResetTimer = window.setTimeout(() => {
      el.surface.classList.remove("is-wheeling");
    }, 140);

    const sensitivity = e.ctrlKey ? 0.01 : 0.0022;
    const factor = Math.exp(-e.deltaY * sensitivity);
    zoomAt(zoom * factor, e.clientX, e.clientY);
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
    zoomAt(pinchState.startZoom * (dist / pinchState.startDist), midX, midY);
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
      applyTransform();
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
    zoomAt(zoom * ZOOM_STEP);
  } else if (e.key === "-" || e.key === "_") {
    e.preventDefault();
    zoomAt(zoom / ZOOM_STEP);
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

function applyDarkMode() {
  document.body.classList.toggle("is-dark", isDarkMode);
  if (!el.btnTheme) return;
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

function toggleDarkMode() {
  isDarkMode = !isDarkMode;
  try {
    localStorage.setItem("palimpsest-02-theme", isDarkMode ? "dark" : "light");
  } catch {
    // Ignore storage failures
  }
  applyDarkMode();
}

applyDarkMode();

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
  zoomAt(zoom * ZOOM_STEP);
});

el.btnZoomOut?.addEventListener("click", (e) => {
  e.stopPropagation();
  zoomAt(zoom / ZOOM_STEP);
});

el.btnZoomReset?.addEventListener("click", (e) => {
  e.stopPropagation();
  resetZoom();
});

async function init() {
  const res = await fetch("./data/busts.json?v=9");
  const dataset = await res.json();
  allBusts = Array.isArray(dataset.items) ? dataset.items : [];
  updateAlignButtonsUi();
  applyLayerVisibility();
  renderAllStatues();
}

init();
