const captureInput = document.getElementById("captureId");
const cspBypass = document.getElementById("cspBypass");
const button = document.getElementById("activate");
const freezeButton = document.getElementById("freeze");
const unfreezeButton = document.getElementById("unfreeze");
const status = document.getElementById("status");

// Restore last-used captureId for convenience.
chrome.storage.local.get(["lastCaptureId", "cspBypass"], (data) => {
  if (data.lastCaptureId) captureInput.value = data.lastCaptureId;
  if (data.cspBypass) cspBypass.checked = true;
});

function setStatus(msg, kind) {
  status.textContent = msg;
  status.className = "status" + (kind ? " " + kind : "");
}

button.addEventListener("click", async () => {
  const captureId = captureInput.value.trim();
  if (!captureId) {
    setStatus("Paste a captureId first.", "err");
    return;
  }

  // Basic sanity: UUID-ish.
  if (!/^[a-f0-9-]{30,}$/i.test(captureId)) {
    setStatus("Doesn't look like a valid captureId.", "err");
    return;
  }

  chrome.storage.local.set({
    lastCaptureId: captureId,
    cspBypass: cspBypass.checked,
  });

  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });
  if (!tab?.id) {
    setStatus("No active tab.", "err");
    return;
  }

  button.disabled = true;
  setStatus("Injecting…");

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: activatePicker,
      args: [captureId, cspBypass.checked],
    });
    setStatus("Picker active. Click an element on the page.", "ok");
    setTimeout(() => window.close(), 800);
  } catch (e) {
    setStatus("Failed: " + (e?.message || String(e)), "err");
  } finally {
    button.disabled = false;
  }
});

freezeButton.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });
  if (!tab?.id) {
    setStatus("No active tab.", "err");
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: freezePage,
      args: [5],
    });
    // Close immediately — the countdown is running; the user needs to go
    // reproduce the dropdown/hover state on the page.
    window.close();
  } catch (e) {
    setStatus("Failed: " + (e?.message || String(e)), "err");
  }
});

unfreezeButton.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });
  if (!tab?.id) {
    setStatus("No active tab.", "err");
    return;
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: unfreezePage,
    });
    if (results?.[0]?.result === "unfrozen") {
      setStatus("Unfrozen — page is live again.", "ok");
    } else {
      setStatus("Page isn't frozen.");
    }
  } catch (e) {
    setStatus("Failed: " + (e?.message || String(e)), "err");
  }
});

// This function is serialized and run in the page's MAIN world via chrome.scripting.
function activatePicker(captureId, useCspBypass) {
  // Drop the freeze badge so it can't end up inside a capture.
  document.getElementById("__figmashot_freeze_badge__")?.remove();

  const endpoint =
    "https://mcp.figma.com/mcp/capture/" + captureId + "/submit";
  location.hash =
    "figmacapture=" +
    captureId +
    "&figmaendpoint=" +
    encodeURIComponent(endpoint) +
    "&figmaselector=*";

  if (useCspBypass) {
    fetch("https://mcp.figma.com/mcp/html-to-design/capture.js")
      .then((r) => r.text())
      .then((src) => {
        // Indirect eval = global scope.
        (0, eval)(src);
      });
  } else {
    const s = document.createElement("script");
    s.src = "https://mcp.figma.com/mcp/html-to-design/capture.js";
    document.head.appendChild(s);
  }
}

// This function is serialized and run in the page's MAIN world via
// chrome.scripting. It must stay fully self-contained.
function freezePage(delaySeconds) {
  const BADGE_ID = "__figmashot_freeze_badge__";

  // Restarting the countdown? Drop the stale badge.
  document.getElementById(BADGE_ID)?.remove();

  const badge = document.createElement("div");
  badge.id = BADGE_ID;
  badge.style.cssText =
    "position:fixed;top:12px;right:12px;z-index:2147483647;" +
    "background:#1a1a1a;color:#fff;" +
    "font:600 13px/1 -apple-system,system-ui,sans-serif;" +
    "padding:10px 14px;border-radius:8px;" +
    "box-shadow:0 2px 12px rgba(0,0,0,.4);pointer-events:none;";
  badge.textContent = "❄ Freeze in " + delaySeconds + "…";
  document.documentElement.appendChild(badge);

  let remaining = delaySeconds;
  const tick = setInterval(() => {
    remaining -= 1;
    if (remaining > 0) {
      badge.textContent = "❄ Freeze in " + remaining + "…";
      return;
    }
    clearInterval(tick);
    freeze();
  }, 1000);

  function freeze() {
    // 1. Kill pending timers (toast auto-hide, carousels) so nothing
    //    re-appends to the new body after the swap.
    const maxTimerId = setTimeout(() => {}, 0);
    for (let i = 1; i <= maxTimerId; i++) {
      clearTimeout(i);
      clearInterval(i);
    }

    // 2. Sync ephemeral form state into attributes so cloneNode keeps it.
    for (const el of document.querySelectorAll("input")) {
      if (el.type === "checkbox" || el.type === "radio") {
        el.toggleAttribute("checked", el.checked);
      } else {
        el.setAttribute("value", el.value);
      }
    }
    for (const el of document.querySelectorAll("textarea")) {
      el.textContent = el.value;
    }
    for (const el of document.querySelectorAll("select")) {
      for (const opt of el.options) {
        opt.toggleAttribute("selected", opt.selected);
      }
    }

    // 3. Scroll positions live in properties, not attributes — stash them.
    for (const el of document.querySelectorAll("*")) {
      if (el.scrollTop || el.scrollLeft) {
        el.setAttribute(
          "data-figmashot-scroll",
          el.scrollTop + "," + el.scrollLeft
        );
      }
    }
    const winX = scrollX;
    const winY = scrollY;

    // 4. Shown Popover-API elements render in the top layer — state cloneNode
    //    can't see. Stash their on-screen rects.
    try {
      for (const el of document.querySelectorAll(":popover-open")) {
        const r = el.getBoundingClientRect();
        el.setAttribute(
          "data-figmashot-popover",
          [r.left, r.top, r.width, r.height].join(",")
        );
      }
    } catch (e) {
      // :popover-open unsupported — nothing to preserve.
    }

    // 5. Clone & swap. The clone carries zero page event listeners; dismiss
    //    handlers on document/window keep firing but mutate the detached
    //    old tree, which is invisible.
    badge.remove(); // keep both trees identical for canvas pairing
    const oldRoot = document.documentElement;
    const newRoot = oldRoot.cloneNode(true);
    oldRoot.replaceWith(newRoot);

    // 6a. Copy canvas pixels (cloned canvases are blank). Same structure in
    //     both trees, so index pairing is safe.
    const oldCanvases = oldRoot.querySelectorAll("canvas");
    const newCanvases = newRoot.querySelectorAll("canvas");
    newCanvases.forEach((c, i) => {
      try {
        c.getContext("2d").drawImage(oldCanvases[i], 0, 0);
      } catch (e) {
        // Tainted canvas or unreadable WebGL buffer — leave blank.
      }
    });

    // 6b. Restore scroll positions.
    for (const el of newRoot.querySelectorAll("[data-figmashot-scroll]")) {
      const [top, left] = el
        .getAttribute("data-figmashot-scroll")
        .split(",")
        .map(Number);
      el.scrollTop = top;
      el.scrollLeft = left;
      el.removeAttribute("data-figmashot-scroll");
    }
    scrollTo(winX, winY);

    // 6c. Force-show former popovers at their recorded rects.
    for (const el of newRoot.querySelectorAll("[data-figmashot-popover]")) {
      const [left, top, width, height] = el
        .getAttribute("data-figmashot-popover")
        .split(",")
        .map(Number);
      el.removeAttribute("popover");
      el.removeAttribute("data-figmashot-popover");
      el.style.position = "fixed";
      el.style.left = left + "px";
      el.style.top = top + "px";
      el.style.width = width + "px";
      el.style.height = height + "px";
      el.style.margin = "0";
      el.style.zIndex = "2147483646";
    }

    // 6d. Pause CSS animations so the frozen page stops moving.
    const pause = document.createElement("style");
    pause.textContent =
      "*, *::before, *::after { animation-play-state: paused !important; }";
    (document.head || newRoot).appendChild(pause);

    // 6e. Links still navigate on plain click (no JS needed) — block that so
    //     a misclick can't destroy the frozen state. Skip the picker's own
    //     toolbar; propagation is untouched so the picker still works.
    const blocker = (e) => {
      if (!e.target.closest?.("#__figma_capture_toolbar_host__")) {
        e.preventDefault();
      }
    };
    document.addEventListener("click", blocker, true);

    // 6f. Stash what unfreezePage needs to swap the live page back in. The
    //     old tree keeps its element listeners and its data-figmashot-scroll
    //     markers (only the clone's were cleaned up).
    window.__figmashot_unfreeze__ = { oldRoot, blocker };

    badge.textContent = "❄ Frozen — unfreeze from the popup, or reload";
    newRoot.appendChild(badge);
  }
}

// This function is serialized and run in the page's MAIN world via
// chrome.scripting. It must stay fully self-contained. Best-effort reverse of
// freezePage: element listeners survive detachment, so swapping the original
// tree back restores the live page — except timers killed at freeze time,
// which stay dead until a real reload.
function unfreezePage() {
  const state = window.__figmashot_unfreeze__;
  if (!state) return "not-frozen";

  document.removeEventListener("click", state.blocker, true);

  const x = scrollX;
  const y = scrollY;
  document.documentElement.replaceWith(state.oldRoot);
  scrollTo(x, y);

  // Element scroll state doesn't survive detach/reattach — restore it from
  // the markers freezePage left on the original tree, and clean them up.
  for (const el of state.oldRoot.querySelectorAll("[data-figmashot-scroll]")) {
    const [top, left] = el
      .getAttribute("data-figmashot-scroll")
      .split(",")
      .map(Number);
    el.scrollTop = top;
    el.scrollLeft = left;
    el.removeAttribute("data-figmashot-scroll");
  }
  for (const el of state.oldRoot.querySelectorAll("[data-figmashot-popover]")) {
    el.removeAttribute("data-figmashot-popover");
  }

  delete window.__figmashot_unfreeze__;
  return "unfrozen";
}
