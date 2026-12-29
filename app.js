/**
 * Palimpsest 02 — Layered 0.5px Single-Line Sculpture Busts
 *
 * Always loads and overlays every aligned statue in the active collection:
 * single-line outer silhouette, circular iris outlines, single-line nose
 * contour, and single lip-parting mouth line across three museums:
 *   - Rijksmuseum, Amsterdam (84)
 *   - Victoria & Albert Museum, London (60)
 *   - National Gallery of Art, Washington (63)
 *
 * Smoothly transitions between 6 alignment anchors (Eyes, Nose, Mouth, Head,
 * Top, Base) using a retargetable easeInOutCubic tween (inspired by Vortex),
 * and lets viewers toggle each drawing element (Outline, Eyes, Nose, Mouth).
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const STAGGER_MS = 8;
const TRANSITION_MS = 800; // Matches Vortex's calm 800ms easeInOutCubic glide

const MUSEUM_META = {
  rijks: { short: "Rijksmuseum", name: "Rijksmuseum, Amsterdam", linkLabel: "Rijksmuseum ↗" },
  va: { short: "V&A", name: "Victoria & Albert Museum, London", linkLabel: "V&A ↗" },
  nga: { short: "National Gallery", name: "National Gallery of Art, Washington", linkLabel: "National Gallery ↗" },
};

const COLLECTION_ORDER = ["all", "rijks", "va", "nga"];
const ALIGN_MODES = ["eyes", "nose", "mouth", "head", "top", "base"];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

let allBusts = [];
let activeCollection = "all"; // "all" | "rijks" | "va" | "nga"
let activeAlign = "eyes"; // "eyes" | "nose" | "mouth" | "head" | "top" | "base"
let poolBusts = [];
let activeItems = [];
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
  btnCollection: document.getElementById("btn-collection"),
  setIndicator: document.getElementById("set-indicator"),
  btnTheme: document.getElementById("btn-theme"),
  btnSources: document.getElementById("btn-sources"),
  btnZoomIn: document.getElementById("btn-zoom-in"),
  btnZoomOut: document.getElementById("btn-zoom-out"),
  btnZoomReset: document.getElementById("btn-zoom-reset"),
  btnCloseDrawer: document.getElementById("btn-close-drawer"),
  drawer: document.getElementById("attribution-drawer"),
  drawerBackdrop: document.getElementById("drawer-backdrop"),
  drawerTitle: document.querySelector(".drawer-title"),
  drawerSubtitle: document.getElementById("drawer-subtitle"),
  attributionList: document.getElementById("attribution-list"),
};

function shuffleCopy(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getCollectionLabel(col = activeCollection) {
  if (col === "all") return "All Museums";
  return MUSEUM_META[col]?.short || col;
}

function rebuildPool() {
  poolBusts =
    activeCollection === "all"
      ? allBusts
      : allBusts.filter((b) => b.c === activeCollection);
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
  el.layersGroup.classList.remove("has-highlight");
  el.layersGroup.replaceChildren();
}

function targetOpacityForCount(count) {
  return Number(Math.max(0.068, Math.min(0.14, 6.2 / Math.max(count, 40))).toFixed(4));
}

function updateFooterLabels() {
  const total = poolBusts.length;
  if (el.btnCollection) {
    el.btnCollection.textContent = getCollectionLabel();
  }
  if (el.setIndicator) {
    el.setIndicator.textContent = `${total} Busts`;
  }
  if (el.btnSources) {
    el.btnSources.textContent = `Sources (${total})`;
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
  el.svg.dataset.align = mode;
  updateAlignButtonsUi();

  const now = performance.now();
  // Retarget each bust cleanly from its *current* interpolated transform so rapid clicks never jump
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
   Render Every Single Statue in the Active Collection (Never a Subset)
   -------------------------------------------------------------------------- */

function renderAllStatues() {
  if (poolBusts.length === 0) return;

  renderToken += 1;
  const token = renderToken;
  clearLayers();

  const items = shuffleCopy(poolBusts);
  const targetOpacity = targetOpacityForCount(items.length);
  const batchPerTick = items.length > 100 ? 4 : 2;

  activeItems = items;
  el.svg.dataset.count = String(items.length);
  el.svg.dataset.align = activeAlign;
  updateFooterLabels();

  if (el.drawer.classList.contains("is-open")) {
    renderAttributionList();
  }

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

function cycleCollection() {
  const idx = COLLECTION_ORDER.indexOf(activeCollection);
  activeCollection = COLLECTION_ORDER[(idx + 1) % COLLECTION_ORDER.length];
  rebuildPool();
  renderAllStatues();
}

/* --------------------------------------------------------------------------
   Scholarly Attribution Drawer (Hover a bust to highlight its lines)
   -------------------------------------------------------------------------- */

function setHighlightedBust(uid) {
  const nodes = el.layersGroup.querySelectorAll(".bust-layer");
  if (!uid) {
    el.layersGroup.classList.remove("has-highlight");
    nodes.forEach((n) => n.classList.remove("is-highlighted"));
    return;
  }
  let matched = false;
  nodes.forEach((n) => {
    const isHit = n.dataset.bustId === uid;
    n.classList.toggle("is-highlighted", isHit);
    if (isHit) matched = true;
  });
  el.layersGroup.classList.toggle("has-highlight", matched);
}

const DRAWER_PAGE_SIZE = 36;
let drawerItems = [];
let drawerRenderedCount = 0;

function createSourceCard(item) {
  const uid = `${item.c}:${item.id}`;
  const metaInfo = MUSEUM_META[item.c] || { short: "", linkLabel: "Museum ↗" };

  const card = document.createElement("article");
  card.className = "source-card";
  card.addEventListener("mouseenter", () => setHighlightedBust(uid));
  card.addEventListener("mouseleave", () => setHighlightedBust(null));

  const thumb = document.createElement("img");
  thumb.className = "source-thumb";
  thumb.src = item.s;
  thumb.alt = item.t;
  thumb.loading = "lazy";
  thumb.decoding = "async";
  thumb.referrerPolicy = "no-referrer";

  const meta = document.createElement("div");
  meta.className = "source-meta";

  const title = document.createElement("h4");
  title.className = "source-title";
  title.textContent = item.t;

  const artist = document.createElement("p");
  artist.className = "source-artist";
  artist.textContent = item.d ? `${item.a} (${item.d})` : item.a;

  const links = document.createElement("div");
  links.className = "source-links";

  const idSpan = document.createElement("span");
  idSpan.className = "source-id";
  idSpan.textContent = item.id;

  const webLink = document.createElement("a");
  webLink.className = "source-link";
  webLink.href = item.u;
  webLink.target = "_blank";
  webLink.rel = "noopener noreferrer";
  webLink.textContent = metaInfo.linkLabel;

  links.append(idSpan, webLink);
  meta.append(title, artist, links);
  card.append(thumb, meta);
  return card;
}

function appendNextDrawerBatch() {
  const existingBtn = el.attributionList.querySelector(".drawer-load-more");
  if (existingBtn) existingBtn.remove();

  const nextEnd = Math.min(drawerItems.length, drawerRenderedCount + DRAWER_PAGE_SIZE);
  const fragment = document.createDocumentFragment();
  for (let i = drawerRenderedCount; i < nextEnd; i++) {
    fragment.appendChild(createSourceCard(drawerItems[i]));
  }
  drawerRenderedCount = nextEnd;

  if (drawerRenderedCount < drawerItems.length) {
    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "drawer-load-more";
    moreBtn.textContent = `Show more (${drawerRenderedCount} of ${drawerItems.length})`;
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      appendNextDrawerBatch();
    });
    fragment.appendChild(moreBtn);
  }

  el.attributionList.appendChild(fragment);
}

function renderAttributionList() {
  el.attributionList.innerHTML = "";
  el.attributionList.scrollTop = 0;
  drawerItems = activeItems.length > 0 ? activeItems : poolBusts;
  drawerRenderedCount = 0;
  const colName = activeCollection === "all" ? "3 Museums" : getCollectionLabel();

  if (el.drawerTitle) {
    el.drawerTitle.textContent = `${colName} — ${drawerItems.length} Busts`;
  }
  if (el.drawerSubtitle) {
    el.drawerSubtitle.textContent =
      activeCollection === "all"
        ? "Rijksmuseum · V&A · National Gallery of Art"
        : MUSEUM_META[activeCollection]?.name || "";
  }

  appendNextDrawerBatch();
}

function setDrawerOpen(open) {
  if (open) {
    renderAttributionList();
  } else {
    setHighlightedBust(null);
  }
  el.drawer.classList.toggle("is-open", open);
  el.drawer.setAttribute("aria-hidden", String(!open));
  el.drawerBackdrop.hidden = !open;
  el.btnSources?.setAttribute("aria-expanded", String(open));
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
    if (el.drawer.classList.contains("is-open")) return;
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
    if (el.drawer.classList.contains("is-open")) {
      setDrawerOpen(false);
    } else if (zoom !== 1 || panX !== 0 || panY !== 0) {
      resetZoom();
    }
  } else if (!el.drawer.classList.contains("is-open")) {
    if (e.key === "+" || e.key === "=") {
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

el.btnCollection?.addEventListener("click", (e) => {
  e.stopPropagation();
  cycleCollection();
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

el.btnSources?.addEventListener("click", (e) => {
  e.stopPropagation();
  setDrawerOpen(!el.drawer.classList.contains("is-open"));
});

el.btnCloseDrawer?.addEventListener("click", () => setDrawerOpen(false));
el.drawerBackdrop?.addEventListener("click", () => setDrawerOpen(false));

async function init() {
  const res = await fetch("./data/busts.json?v=8");
  const dataset = await res.json();
  allBusts = Array.isArray(dataset.items) ? dataset.items : [];
  rebuildPool();
  updateAlignButtonsUi();
  applyLayerVisibility();
  updateFooterLabels();
  renderAllStatues();
}

init();
