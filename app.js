/**
 * Palimpsest 02 — Layered 0.5px Single-Line Sculpture Busts
 *
 * Overlays aligned single-line outer silhouettes, single-line eye contours,
 * and central circular irises extracted from 207 no-background studio
 * photographs of human bust sculptures across three collections:
 *   - Rijksmuseum, Amsterdam (84)
 *   - Victoria & Albert Museum, London (60)
 *   - National Gallery of Art, Washington (63)
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const SET_SIZE = 24;
const SET_LAYER_OPACITY = 0.24;

const STATIC_STAGGER_MS = 38;
const ALL_STAGGER_MS = 8;

const CONTINUAL_SWAP_MS = 460;
const CONTINUAL_FADE_MS = 960;
const CONTINUAL_INITIAL_STAGGER_MS = 48;
const CONTINUAL_INITIAL_FADE_MS = 420;

const MUSEUM_META = {
  rijks: { short: "Rijksmuseum", name: "Rijksmuseum, Amsterdam", linkLabel: "Rijksmuseum ↗" },
  va: { short: "V&A", name: "Victoria & Albert Museum, London", linkLabel: "V&A ↗" },
  nga: { short: "National Gallery", name: "National Gallery of Art, Washington", linkLabel: "National Gallery ↗" },
};

const COLLECTION_ORDER = ["all", "rijks", "va", "nga"];

let allBusts = [];
let activeCollection = "all"; // "all" | "rijks" | "va" | "nga"
let poolBusts = [];
let dealQueue = [];
let activeItems = [];
let appMode = "continual"; // "continual" | "static"
let showAllBusts = false;

let renderToken = 0;
let stampTimer = null;
let continualRafId = null;
let continualSlots = [];
let continualLastSwapAt = 0;
let continualLastInitialAt = 0;

const el = {
  surface: document.getElementById("canvas-surface"),
  layerStack: document.getElementById("layer-stack"),
  svg: document.getElementById("palimpsest-svg"),
  layersGroup: document.getElementById("bust-layers"),
  btnCollection: document.getElementById("btn-collection"),
  setIndicator: document.getElementById("set-indicator"),
  btnMode: document.getElementById("btn-mode"),
  btnTheme: document.getElementById("btn-theme"),
  btnDensity: document.getElementById("btn-density"),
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
  dealQueue = shuffleCopy(poolBusts);
}

function pullNextBust(excludeIds = null) {
  if (poolBusts.length === 0) return null;
  let attempts = 0;
  while (attempts < poolBusts.length + 2) {
    if (dealQueue.length === 0) {
      dealQueue = shuffleCopy(poolBusts);
    }
    const candidate = dealQueue.shift();
    const uid = `${candidate.c}:${candidate.id}`;
    if (!excludeIds || !excludeIds.has(uid)) {
      return candidate;
    }
    dealQueue.push(candidate);
    attempts += 1;
  }
  return dealQueue.shift() || poolBusts[0];
}

function dealBatch(count) {
  if (count >= poolBusts.length) {
    return shuffleCopy(poolBusts);
  }
  const picked = [];
  const used = new Set();
  while (picked.length < count && picked.length < poolBusts.length) {
    const item = pullNextBust(used);
    if (!item) break;
    used.add(`${item.c}:${item.id}`);
    picked.push(item);
  }
  return picked;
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

function createBustSvgGroup(item, isContinual = false) {
  const g = document.createElementNS(SVG_NS, "g");
  g.setAttribute("class", isContinual ? "bust-layer is-continual-slot" : "bust-layer");
  g.dataset.bustId = `${item.c}:${item.id}`;
  g.style.opacity = "0";

  const outline = document.createElementNS(SVG_NS, "path");
  outline.setAttribute("class", "bust-outline");
  outline.setAttribute("d", item.o);

  const leftEye = document.createElementNS(SVG_NS, "path");
  leftEye.setAttribute("class", "bust-eye");
  leftEye.setAttribute("d", item.el);

  const rightEye = document.createElementNS(SVG_NS, "path");
  rightEye.setAttribute("class", "bust-eye");
  rightEye.setAttribute("d", item.er);

  g.append(outline, leftEye, rightEye);

  const leftIris = createIrisCircle(item.il);
  const rightIris = createIrisCircle(item.ir);
  if (leftIris) g.appendChild(leftIris);
  if (rightIris) g.appendChild(rightIris);

  return g;
}

function stopContinualLoop() {
  if (continualRafId !== null) {
    cancelAnimationFrame(continualRafId);
    continualRafId = null;
  }
}

function clearLayers() {
  window.clearTimeout(stampTimer);
  stopContinualLoop();
  continualSlots = [];
  el.layersGroup.classList.remove("has-highlight");
  el.layersGroup.replaceChildren();
}

function currentTargetOpacity(countOverride = null) {
  const count = countOverride ?? (showAllBusts ? poolBusts.length : Math.min(SET_SIZE, poolBusts.length));
  if (!showAllBusts) return SET_LAYER_OPACITY;
  // Smoothly scale layer opacity for larger aggregates (60..207) so eyes & hairlines stay gossamer
  return Number(Math.max(0.068, Math.min(0.16, 6.2 / Math.max(count, 24))).toFixed(4));
}

function updateFooterLabels() {
  const total = poolBusts.length;
  const shown = showAllBusts ? total : Math.min(SET_SIZE, total);

  if (el.btnCollection) {
    el.btnCollection.textContent = getCollectionLabel();
  }
  if (el.setIndicator) {
    el.setIndicator.textContent = showAllBusts
      ? `${total} Busts`
      : `${shown} of ${total}`;
  }
  if (el.btnDensity) {
    el.btnDensity.textContent = showAllBusts ? `Set of ${SET_SIZE}` : `All ${total}`;
    el.btnDensity.classList.toggle("is-active", showAllBusts);
    el.btnDensity.title = showAllBusts
      ? `Switch to ${SET_SIZE}-bust layered set`
      : `Overlay all ${total} aligned busts at once`;
  }
  if (el.btnSources) {
    el.btnSources.textContent = `Sources (${shown})`;
  }
}

/* --------------------------------------------------------------------------
   Continual Morphing Mode (24 aligned busts continuously dissolving & emerging)
   -------------------------------------------------------------------------- */

function startContinualMode() {
  if (poolBusts.length === 0) return;

  if (showAllBusts) {
    renderStaticComposition();
    return;
  }

  renderToken += 1;
  const token = renderToken;
  clearLayers();

  const targetCount = Math.min(SET_SIZE, poolBusts.length);
  const baseOpacity = currentTargetOpacity(targetCount);

  el.svg.dataset.mode = "continual";
  continualLastSwapAt = performance.now();
  continualLastInitialAt = 0;
  activeItems = [];
  updateFooterLabels();

  const getActiveIdSet = () =>
    new Set(continualSlots.filter((s) => s.state !== "exiting").map((s) => `${s.item.c}:${s.item.id}`));

  const syncActiveItems = () => {
    activeItems = continualSlots.filter((s) => s.state !== "exiting").map((s) => s.item);
  };

  const tick = (now) => {
    if (appMode !== "continual" || showAllBusts || token !== renderToken) return;

    const liveSlots = continualSlots.filter((s) => s.state !== "exiting");

    if (liveSlots.length < targetCount) {
      if (now - continualLastInitialAt >= CONTINUAL_INITIAL_STAGGER_MS) {
        const nextItem = pullNextBust(getActiveIdSet());
        if (nextItem) {
          const node = createBustSvgGroup(nextItem, true);
          el.layersGroup.appendChild(node);
          continualSlots.push({
            item: nextItem,
            node,
            state: "entering",
            alpha: 0,
            fadeStart: now,
            fadeDuration: CONTINUAL_INITIAL_FADE_MS,
          });
          continualLastInitialAt = now;
          continualLastSwapAt = now;
          syncActiveItems();
        }
      }
    } else if (now - continualLastSwapAt >= CONTINUAL_SWAP_MS && poolBusts.length > targetCount) {
      const oldest = liveSlots.find((s) => s.state === "steady") || liveSlots[0];
      if (oldest) {
        oldest.state = "exiting";
        oldest.fadeStart = now;
        oldest.fadeStartAlpha = oldest.alpha;
        oldest.fadeDuration = CONTINUAL_FADE_MS;

        const nextItem = pullNextBust(getActiveIdSet());
        if (nextItem) {
          const node = createBustSvgGroup(nextItem, true);
          el.layersGroup.appendChild(node);
          continualSlots.push({
            item: nextItem,
            node,
            state: "entering",
            alpha: 0,
            fadeStart: now,
            fadeDuration: CONTINUAL_FADE_MS,
          });
        }
        continualLastSwapAt = now;
        syncActiveItems();
      }
    }

    for (let i = continualSlots.length - 1; i >= 0; i--) {
      const slot = continualSlots[i];
      if (slot.state === "entering") {
        const t = Math.min(1, (now - slot.fadeStart) / slot.fadeDuration);
        slot.alpha = t * (2 - t);
        if (t >= 1) {
          slot.alpha = 1;
          slot.state = "steady";
        }
        slot.node.style.opacity = (baseOpacity * slot.alpha).toFixed(4);
      } else if (slot.state === "exiting") {
        const t = Math.min(1, (now - slot.fadeStart) / slot.fadeDuration);
        const startA = slot.fadeStartAlpha ?? 1;
        slot.alpha = startA * (1 - t);
        if (t >= 1 || slot.alpha <= 0.002) {
          slot.node.remove();
          continualSlots.splice(i, 1);
        } else {
          slot.node.style.opacity = (baseOpacity * slot.alpha).toFixed(4);
        }
      }
    }

    continualRafId = requestAnimationFrame(tick);
  };

  continualRafId = requestAnimationFrame(tick);
}

/* --------------------------------------------------------------------------
   Static Layered Mode (Plots each bust outline, eyes & irises onto paper)
   -------------------------------------------------------------------------- */

function renderStaticComposition() {
  if (poolBusts.length === 0) return;

  renderToken += 1;
  const token = renderToken;
  clearLayers();

  const count = showAllBusts ? poolBusts.length : Math.min(SET_SIZE, poolBusts.length);
  const items = dealBatch(count);
  const targetOpacity = currentTargetOpacity(count);
  const staggerMs = showAllBusts ? ALL_STAGGER_MS : STATIC_STAGGER_MS;
  const batchPerTick = showAllBusts && items.length > 100 ? 3 : 1;

  activeItems = items;
  el.svg.dataset.mode = showAllBusts ? "all" : "static";
  updateFooterLabels();

  if (el.drawer.classList.contains("is-open")) {
    renderAttributionList();
  }

  let i = 0;
  const stampNext = () => {
    if (token !== renderToken || i >= items.length) return;
    const chunk = [];
    for (let k = 0; k < batchPerTick && i < items.length; k++) {
      const node = createBustSvgGroup(items[i], false);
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
      stampTimer = window.setTimeout(stampNext, staggerMs);
    }
  };

  stampNext();
}

function handleCanvasAdvance() {
  if (showAllBusts) {
    renderStaticComposition();
  } else if (appMode === "continual") {
    startContinualMode();
  } else {
    renderStaticComposition();
  }
}

/* --------------------------------------------------------------------------
   Collection, Mode & Density Toggles
   -------------------------------------------------------------------------- */

function cycleCollection() {
  const idx = COLLECTION_ORDER.indexOf(activeCollection);
  activeCollection = COLLECTION_ORDER[(idx + 1) % COLLECTION_ORDER.length];
  rebuildPool();
  updateModeToggleUi();
  if (showAllBusts || appMode === "static") {
    renderStaticComposition();
  } else {
    startContinualMode();
  }
  if (el.drawer.classList.contains("is-open")) {
    renderAttributionList();
  }
}

function updateModeToggleUi() {
  if (!el.btnMode) return;
  const isContinual = appMode === "continual" && !showAllBusts;
  el.btnMode.classList.toggle("is-continual", isContinual);
  el.btnMode.setAttribute("aria-pressed", String(isContinual));
  el.btnMode.setAttribute(
    "aria-label",
    isContinual
      ? "Continual mode. Switch to static mode."
      : "Static mode. Switch to continual morphing mode."
  );
  el.btnMode.title = isContinual
    ? "Continual mode — click for static"
    : "Static mode — click for continual";
}

function toggleMode() {
  if (showAllBusts) {
    showAllBusts = false;
    appMode = "continual";
    updateModeToggleUi();
    startContinualMode();
    return;
  }

  if (appMode === "static") {
    appMode = "continual";
    updateModeToggleUi();
    startContinualMode();
  } else {
    appMode = "static";
    stopContinualLoop();
    const baseOpacity = currentTargetOpacity(SET_SIZE);
    for (let i = continualSlots.length - 1; i >= 0; i--) {
      const slot = continualSlots[i];
      if (slot.state === "exiting") {
        slot.node.remove();
        continualSlots.splice(i, 1);
      } else {
        slot.node.classList.remove("is-continual-slot");
        slot.node.style.opacity = String(baseOpacity);
      }
    }
    el.svg.dataset.mode = "static";
    updateModeToggleUi();
  }
}

function toggleDensity() {
  showAllBusts = !showAllBusts;
  updateModeToggleUi();
  if (showAllBusts) {
    renderStaticComposition();
  } else if (appMode === "continual") {
    startContinualMode();
  } else {
    renderStaticComposition();
  }
}

/* --------------------------------------------------------------------------
   Scholarly Attribution Drawer (Hover a bust to highlight its outline + eyes)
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
  drawerItems = activeItems.length > 0 ? activeItems : poolBusts.slice(0, SET_SIZE);
  drawerRenderedCount = 0;
  const colName = activeCollection === "all" ? "3 Museums" : getCollectionLabel();

  if (el.drawerTitle) {
    el.drawerTitle.textContent = showAllBusts
      ? `${colName} — ${drawerItems.length} Busts`
      : `Current Set — ${drawerItems.length} Busts`;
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
   Zoom & Pan (Mouse Wheel, Pinch, Drag, Keyboard)
   -------------------------------------------------------------------------- */

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 6.0;
const ZOOM_STEP = 1.25;

let zoom = 1;
let panX = 0;
let panY = 0;
let wheelResetTimer = null;
let suppressNextClick = false;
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
    suppressNextClick = true;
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
      suppressNextClick = true;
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

el.surface.addEventListener("click", () => {
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  handleCanvasAdvance();
});

el.surface.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "Enter") {
    e.preventDefault();
    handleCanvasAdvance();
  }
});

window.addEventListener("keydown", (e) => {
  if (e.code === "Escape") {
    if (el.drawer.classList.contains("is-open")) {
      setDrawerOpen(false);
    } else if (zoom !== 1 || panX !== 0 || panY !== 0) {
      resetZoom();
    }
  } else if (e.code === "Space" && !el.drawer.classList.contains("is-open")) {
    e.preventDefault();
    handleCanvasAdvance();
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

el.btnCollection?.addEventListener("click", (e) => {
  e.stopPropagation();
  cycleCollection();
});

el.btnMode?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleMode();
});

el.btnTheme?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleDarkMode();
});

el.btnDensity?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleDensity();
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
  const res = await fetch("./data/busts.json?v=2");
  const dataset = await res.json();
  allBusts = Array.isArray(dataset.items) ? dataset.items : [];
  rebuildPool();

  updateModeToggleUi();
  updateFooterLabels();
  if (poolBusts.length > 0) {
    startContinualMode();
  }
}

init();
