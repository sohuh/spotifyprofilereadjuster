// profile-widgets.js
(function () {
  const STORAGE_KEY = "sp_profile_widget_order_v5";

  const MODULES = [
    { key: "top_artists", title: "Top artists this month" },
    { key: "top_tracks", title: "Top tracks this month" },
    { key: "public_playlists", title: "Public Playlists" },
    { key: "recently_played", title: "Recently played artists" },
    { key: "followers", title: "Followers" }
  ];

  console.log("✅ profile-widgets.js injected");

  let scheduled = false;
  let isDragging = false;
  let lastTitle = document.title;

  /* -------------------- DETECT PROFILE PAGE -------------------- */

  function isProfilePage() {
    const wanted = new Set(MODULES.map(m => m.title));
    const texts = [...document.querySelectorAll("div, span")]
      .map(el => el.textContent?.trim())
      .filter(Boolean);
    return texts.some(t => wanted.has(t));
  }

  /* -------------------- STORAGE -------------------- */

  function loadOrder() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const known = MODULES.map(m => m.key);
      if (!raw) return known;

      const parsed = JSON.parse(raw);
      const cleaned = parsed.filter(k => known.includes(k));
      for (const k of known) if (!cleaned.includes(k)) cleaned.push(k);
      return cleaned;
    } catch {
      return MODULES.map(m => m.key);
    }
  }

  function saveOrder(order) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(order));
  }

  /* -------------------- STYLES -------------------- */

  function injectStyles() {
    if (document.getElementById("sp-profile-widget-style")) return;
    const style = document.createElement("style");
    style.id = "sp-profile-widget-style";
    style.textContent = `
      .sp-widget {
        position: relative;
        border: 1px dashed rgba(0,255,0,0.18);
        border-radius: 12px;
        padding-top: 26px;
        margin-bottom: 14px;
      }
      .sp-widget-handle {
        position: absolute;
        top: 6px;
        left: 10px;
        font-size: 12px;
        opacity: 0.80;
        user-select: none;
        pointer-events: none; /* label only; drag works anywhere */
        z-index: 5;
      }
      .sp-widget.dragging { opacity: 0.65; }
      .sp-drop-before { outline: 2px solid rgba(255,255,255,0.22); outline-offset: -2px; }
      .sp-drop-after  { outline: 2px solid rgba(255,255,255,0.22); outline-offset: -2px; }
    `;
    document.head.appendChild(style);
  }

  /* -------------------- FIND SECTION CONTAINERS -------------------- */

  function findSectionByTitle(titleText) {
    const node = [...document.querySelectorAll("div, span")]
      .find(el => el.offsetParent !== null && el.textContent?.trim() === titleText);

    if (!node) return null;

    let el = node;
    for (let i = 0; i < 12; i++) {
      el = el.parentElement;
      if (!el) break;

      const hasItems =
        el.querySelector("a[href]") ||
        el.querySelector("[role='row']") ||
        el.querySelector("[role='list']") ||
        el.querySelector("ul, ol");

      if (hasItems && el.getBoundingClientRect().height > 150) return el;
    }
    return null;
  }

  /* -------------------- HELPERS -------------------- */

  function getCurrentOrder(parent) {
    return [...parent.querySelectorAll(".sp-widget")]
      .map(el => el.dataset.widgetKey)
      .filter(Boolean);
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function clearDropClasses(parent) {
    parent.querySelectorAll(".sp-drop-before, .sp-drop-after")
      .forEach(el => el.classList.remove("sp-drop-before", "sp-drop-after"));
  }

  /* -------------------- DRAG & DROP (PER-PARENT) -------------------- */

  function attachDnD(parent) {
    // IMPORTANT: attach per parent, because Spotify recreates DOM on navigation
    if (parent.dataset.spPwDndAttached === "1") return;
    parent.dataset.spPwDndAttached = "1";

    let draggingKey = null;

    parent.addEventListener("dragstart", (e) => {
      const w = e.target.closest(".sp-widget");
      if (!w) return;

      isDragging = true;
      draggingKey = w.dataset.widgetKey;
      w.classList.add("dragging");

      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", draggingKey || "");
    });

    parent.addEventListener("dragend", (e) => {
      const w = e.target.closest(".sp-widget");
      if (w) w.classList.remove("dragging");

      clearDropClasses(parent);
      draggingKey = null;
      isDragging = false;

      // Re-apply once after drag ends (rebuild map if Spotify rerendered)
      scheduleApply(250);
    });

    parent.addEventListener("dragover", (e) => {
      if (!draggingKey) return;
      e.preventDefault();

      const target = e.target.closest(".sp-widget");
      if (!target || target.dataset.widgetKey === draggingKey) {
        clearDropClasses(parent);
        return;
      }

      const rect = target.getBoundingClientRect();
      const before = (e.clientY - rect.top) < rect.height / 2;

      clearDropClasses(parent);
      target.classList.add(before ? "sp-drop-before" : "sp-drop-after");
    });

    parent.addEventListener("drop", (e) => {
      if (!draggingKey) return;
      e.preventDefault();

      const dragged = parent.querySelector(`[data-widget-key="${draggingKey}"]`);
      if (!dragged) return;

      const target = e.target.closest(".sp-widget");

      // Drop on empty area -> append to end
      if (!target) {
        parent.appendChild(dragged);
      } else if (target.dataset.widgetKey !== draggingKey) {
        const rect = target.getBoundingClientRect();
        const before = (e.clientY - rect.top) < rect.height / 2;
        parent.insertBefore(dragged, before ? target : target.nextSibling);
      }

      const newOrder = getCurrentOrder(parent);
      saveOrder(newOrder);

      clearDropClasses(parent);

      // Apply soon to ensure widgets remain draggable after React updates
      scheduleApply(250);
    });
  }

  /* -------------------- APPLY WIDGETS -------------------- */

  function applyWidgets() {
    if (isDragging) return;
    if (!isProfilePage()) return;

    injectStyles();

    const desiredOrder = loadOrder();
    const map = new Map();

    // Always (re)decorate widgets — never skip this.
    for (const m of MODULES) {
      const el = findSectionByTitle(m.title);
      if (!el) continue;

      el.classList.add("sp-widget");
      el.dataset.widgetKey = m.key;
      el.draggable = true;

      if (!el.querySelector(".sp-widget-handle")) {
        const handle = document.createElement("div");
        handle.className = "sp-widget-handle";
        handle.textContent = "Drag • " + m.title;
        el.prepend(handle);
      }

      map.set(m.key, el);
    }

    if (!map.size) return;

    const parent = map.values().next().value?.parentElement;
    if (!parent) return;

    attachDnD(parent);

    // Only reorder if order differs (prevents flashes)
    const currentOrder = getCurrentOrder(parent);
    if (currentOrder.length && arraysEqual(currentOrder, desiredOrder)) return;

    for (const k of desiredOrder) {
      const el = map.get(k);
      if (el && el.parentElement === parent) parent.appendChild(el);
    }
  }

  /* -------------------- SCHEDULING -------------------- */

  function scheduleApply(delay = 250) {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      applyWidgets();
    }, delay);
  }

  // DOM changes (Spotify re-renders)
  const observer = new MutationObserver(() => scheduleApply(250));
  observer.observe(document.body, { childList: true, subtree: true });

  // Title changes (navigation in desktop)
  setInterval(() => {
    if (document.title !== lastTitle) {
      lastTitle = document.title;
      scheduleApply(400);
    }
  }, 300);

  // Initial run
  setTimeout(() => applyWidgets(), 1200);
})();
