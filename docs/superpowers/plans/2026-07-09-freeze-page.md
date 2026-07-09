# Freeze Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Freeze page in 5 s" button to the Figmashot popup that clone-replaces the DOM so dismissible UI (modals, dropdowns, JS tooltips) can be captured by the picker.

**Architecture:** A new `freezePage(delaySeconds)` function is serialized into the page's MAIN world via the existing `chrome.scripting.executeScript` pattern in `popup.js`. After an on-page countdown it kills pending timers, syncs ephemeral state into attributes, deep-clones `document.documentElement`, and swaps it in — the clone carries no page event listeners, so nothing can dismiss anything. `capture.js` is injected afterwards (existing flow) and operates on the inert clone.

**Tech Stack:** Plain MV3 Chrome extension, no build step, no dependencies. Spec: `docs/superpowers/specs/2026-07-09-freeze-page-design.md`.

## Global Constraints

- No manifest changes — `activeTab` granted by the popup click covers all injection.
- No new dependencies, no build step; all code is plain JS/HTML matching the existing files' style.
- Injected functions (`freezePage`, `activatePicker`) must be fully self-contained — they are serialized by `chrome.scripting.executeScript` and cannot reference anything outside their own body.
- The freeze badge element id is `__figmashot_freeze_badge__` everywhere.
- The picker toolbar host id (owned by Figma's capture.js, referenced read-only) is `__figma_capture_toolbar_host__`.

---

### Task 1: Dismissal fixture page (the RED state)

A local page whose UI dismisses exactly like real-world libraries: Radix-style
`document` **capture-phase** `pointerdown` outside-click, Escape handler,
`window` blur handler, `mouseleave` tooltip, auto-hide toast, plus
canvas/input/scroll state that the freeze must preserve. It doubles as the
regression bed for Task 2.

**Files:**
- Create: `test/fixture.html`

**Interfaces:**
- Produces: `test/fixture.html`, opened as `file://…/test/fixture.html` by Task 2's verification. Element ids consumed later: `#menuBtn`, `#menu`, `#tipBtn`, `#tooltip`, `#toastBtn`, `#toast`, `#cnv`, `#txt`, `#scroller`.

- [ ] **Step 1: Write the fixture page**

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Figmashot freeze fixture</title>
    <style>
      body { font-family: system-ui, sans-serif; padding: 40px; }
      button { margin-right: 12px; }
      [hidden] { display: none !important; }
      #menu {
        position: absolute; background: #fff; border: 1px solid #888;
        padding: 8px 12px; width: 160px; box-shadow: 0 4px 12px rgba(0,0,0,.25);
      }
      #tooltip {
        position: absolute; background: #222; color: #fff;
        padding: 4px 8px; border-radius: 4px; font-size: 12px;
      }
      #toast {
        position: fixed; bottom: 16px; right: 16px; background: #333;
        color: #fff; padding: 10px 14px; border-radius: 6px;
      }
      #scroller {
        height: 120px; overflow: auto; border: 1px solid #ccc; margin-top: 40px;
      }
    </style>
  </head>
  <body>
    <button id="menuBtn">Open menu</button>
    <button id="tipBtn">Hover me</button>
    <button id="toastBtn">Show toast (auto-hides in 3s)</button>

    <div id="menu" hidden><b>Dropdown</b><br />Item one<br />Item two</div>
    <div id="tooltip" hidden>JS tooltip</div>
    <div id="toast" hidden>Saved!</div>

    <p><canvas id="cnv" width="120" height="60"></canvas></p>
    <p><input id="txt" placeholder="type here" /></p>

    <div id="scroller"><div style="height: 600px">tall content — scroll me</div></div>

    <script>
      const menu = document.getElementById("menu");
      const menuBtn = document.getElementById("menuBtn");
      menuBtn.onclick = (e) => {
        menu.hidden = false;
        menu.style.left = e.clientX + "px";
        menu.style.top = e.clientY + 8 + "px";
      };
      // Radix-style dismissal: document CAPTURE-phase pointerdown,
      // Escape on document, blur on window.
      document.addEventListener(
        "pointerdown",
        (e) => {
          if (!menu.hidden && !menu.contains(e.target) && e.target !== menuBtn)
            menu.hidden = true;
        },
        true
      );
      document.addEventListener(
        "keydown",
        (e) => { if (e.key === "Escape") menu.hidden = true; },
        true
      );
      window.addEventListener("blur", () => { menu.hidden = true; });

      const tip = document.getElementById("tooltip");
      const tipBtn = document.getElementById("tipBtn");
      tipBtn.addEventListener("mouseenter", () => {
        const r = tipBtn.getBoundingClientRect();
        tip.hidden = false;
        tip.style.left = r.left + "px";
        tip.style.top = r.bottom + 6 + "px";
      });
      tipBtn.addEventListener("mouseleave", () => { tip.hidden = true; });

      const toast = document.getElementById("toast");
      document.getElementById("toastBtn").onclick = () => {
        toast.hidden = false;
        setTimeout(() => (toast.hidden = true), 3000);
      };

      const ctx = document.getElementById("cnv").getContext("2d");
      ctx.fillStyle = "tomato";
      ctx.fillRect(0, 0, 120, 60);
      ctx.fillStyle = "#fff";
      ctx.fillText("canvas art", 30, 34);
    </script>
  </body>
</html>
```

- [ ] **Step 2: Verify the RED state (dismissal happens without freeze)**

Open `file://<repo>/test/fixture.html` in a browser (Playwright MCP or manually):
1. Click **Open menu** → `#menu` becomes visible.
2. Click empty body space → `#menu` hides (capture-phase outside-click works).
3. Click **Open menu** again, press Escape → `#menu` hides.

Expected: both dismissals fire. This is the behavior the freeze must defeat.

- [ ] **Step 3: Commit**

```bash
git add test/fixture.html
git commit -m "Add dismissal fixture page for freeze-page testing"
```

---

### Task 2: `freezePage` + popup button

**Files:**
- Modify: `extension/popup.js` (new button wiring near the top; new `freezePage` function at the bottom, after `activatePicker`)
- Modify: `extension/popup.html` (new button + `.ghost` style)

**Interfaces:**
- Consumes: `test/fixture.html` from Task 1.
- Produces: `freezePage(delaySeconds)` — self-contained function injected with `world: "MAIN"`; creates/reuses badge element `#__figmashot_freeze_badge__`. Task 3 removes that badge inside `activatePicker`.

- [ ] **Step 1: Add the button to `extension/popup.html`**

After the `#activate` button:

```html
    <button id="freeze" class="ghost">Freeze page in 5 s</button>
    <div class="hint">
      Freeze first if the element disappears on click / hover. Reload the page
      to unfreeze.
    </div>
```

Add to the `<style>` block:

```css
      button.ghost {
        background: #2a2a2a;
        color: #ddd;
        border: 1px solid #3a3a3a;
        margin-top: 8px;
      }
      button.ghost:hover {
        background: #333;
      }
      .hint {
        margin-top: 6px;
        font-size: 10px;
        opacity: 0.55;
        line-height: 1.4;
      }
```

- [ ] **Step 2: Wire the button in `extension/popup.js`**

Near the other element lookups at the top:

```js
const freezeButton = document.getElementById("freeze");
```

After the existing `button.addEventListener(...)` block:

```js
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
```

Note: freezing needs no captureId — do not touch the captureId validation.

- [ ] **Step 3: Add `freezePage` to `extension/popup.js`**

At the bottom of the file, after `activatePicker`:

```js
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
    document.addEventListener(
      "click",
      (e) => {
        if (!e.target.closest?.("#__figma_capture_toolbar_host__")) {
          e.preventDefault();
        }
      },
      true
    );

    badge.textContent = "❄ Frozen — reload to unfreeze";
    newRoot.appendChild(badge);
  }
}
```

- [ ] **Step 4: Verify GREEN against the fixture**

Open `file://<repo>/test/fixture.html` (fresh load). In the page's console (or
Playwright `browser_evaluate`), paste the full source of `freezePage` from
`extension/popup.js`, then run — using a short delay for testing:

```js
freezePage(1);
```

Within the 1-second countdown, click **Open menu**, then after the badge shows
"❄ Frozen":

1. Click empty body space → `#menu` **stays visible** (was dismissed in Task 1 Step 2).
2. Press Escape → `#menu` stays visible.
3. Canvas still shows the tomato "canvas art" rectangle (not blank).
4. Repeat a fresh run typing `hello` into `#txt` and scrolling `#scroller`
   before freezing → after freeze, input still reads `hello`, scroller keeps
   its scroll offset.
5. Repeat a fresh run clicking **Show toast** then freezing within 3 s →
   toast stays past the 3-second mark (its hide timer was killed).

Expected: all five hold. Also verify the real extension path: reload the
unpacked extension at `chrome://extensions`, open the fixture, click
**Freeze page in 5 s** in the popup, open the menu during the countdown —
menu survives the freeze even though opening the popup blurred the window.
(If injection fails on the fixture, enable "Allow access to file URLs" for
Figmashot in `chrome://extensions`, or serve the fixture over
`python3 -m http.server`.)

- [ ] **Step 5: Commit**

```bash
git add extension/popup.js extension/popup.html
git commit -m "Add freeze-page button: clone-replace DOM to capture dismissible UI"
```

---

### Task 3: Badge cleanup on activation + README

**Files:**
- Modify: `extension/popup.js` (top of `activatePicker`)
- Modify: `README.md` (feature docs + limitations)

**Interfaces:**
- Consumes: badge id `__figmashot_freeze_badge__` produced by Task 2's `freezePage`.

- [ ] **Step 1: Remove the freeze badge when the picker activates**

First line inside `activatePicker` in `extension/popup.js`:

```js
function activatePicker(captureId, useCspBypass) {
  // Drop the freeze badge so it can't end up inside a capture.
  document.getElementById("__figmashot_freeze_badge__")?.remove();
```

- [ ] **Step 2: Document the feature in `README.md`**

Insert a new section between "3. Capture an element" and "CSP bypass":

```markdown
## Freezing dismissible UI (dialogs, dropdowns, tooltips)

Modals, dropdowns, and JS tooltips normally vanish the moment you open the
popup or click in picker mode — their outside-click / Escape / blur handlers
fire first. The **Freeze page in 5 s** button defeats them:

1. Click **Freeze page in 5 s** in the popup (no captureId needed yet).
2. The popup closes and a countdown badge appears on the page. Reproduce the
   state you want — open the dropdown, hover the menu — and hold it.
3. On zero the page freezes: the DOM is swapped for an inert deep clone with
   no event listeners, pending timers are killed, and CSS animations pause.
   Nothing can dismiss anything anymore.
4. Open the popup again, paste a `captureId`, **Activate picker**, and click
   the element. Done.
5. Reload the page to unfreeze — the frozen page is intentionally dead.

**What freezing can't preserve:**

- Shadow-DOM content (web components render empty — `cloneNode` can't see
  shadow roots).
- `<video>` frames and cross-origin iframe state (iframes reload).
- Pure CSS `:hover` styling — it un-applies when the mouse leaves; only
  JS-driven tooltips survive.
- Canvas pixels drawn from cross-origin images (tainted canvases stay blank).
```

Also add a row to the Files table for `test/fixture.html`:

```markdown
| `test/fixture.html` | Local test page with dismissible UI for exercising the freeze feature |
```

- [ ] **Step 3: Verify end-to-end**

With the extension reloaded: freeze the fixture with the menu open, activate
the picker with a freshly minted captureId, confirm the badge disappears on
activation, click `#menu`, and confirm the dropdown lands in the Figma file.
(If no captureId is handy, at minimum confirm picker activation removes the
badge and the picker highlight works on the frozen page.)

- [ ] **Step 4: Commit**

```bash
git add extension/popup.js README.md
git commit -m "Remove freeze badge on picker activation; document freeze feature"
```
