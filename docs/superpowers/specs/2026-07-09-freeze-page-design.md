# Freeze Page — capture dismissible UI (design)

**Date:** 2026-07-09
**Status:** Approved

## Problem

Figmashot's picker can't capture dismissible UI (modals, dropdowns, popovers,
JS tooltips): opening the extension popup steals focus, and hovering/clicking
in picker mode fires the page's own dismiss handlers (outside-click, Escape,
`mouseleave`, `blur`), so the element vanishes before it can be captured.

## Chosen approach: clone-replace freeze

At freeze time, deep-clone `document.documentElement` and `replaceWith()` it.
The visible DOM becomes an inert copy that carries **no page event listeners**.
Dismiss handlers registered on `document`/`window` survive but mutate the
*detached* old tree — the visible clone can't be dismissed, by construction.
`capture.js` is injected afterwards and operates on the clone normally.

Rejected alternatives: event suppression (loses to capture-phase listeners
registered before freeze — Radix/Headless UI pattern) and debugger-pause
(freezes `capture.js` itself).

## UX flow

1. Popup gets a second button: **"Freeze page in 5s"**.
2. Click it → popup closes → user reproduces the transient state (opens the
   dropdown, hovers the menu).
3. An on-page badge (fixed, top-right, `pointer-events: none`) counts down
   5…4…3…2…1, then the page freezes; badge shows
   "❄ Frozen — reload to unfreeze".
4. User opens the popup again → pastes captureId → **Activate picker**
   (activation removes the freeze badge so it can't pollute the capture) →
   clicks the element → it lands in Figma.
5. Unfreeze = reload the page. The frozen page is intentionally dead.

## Implementation shape

- `extension/popup.js`: new serialized `freezePage(delaySeconds)` function
  injected into the page's MAIN world via the existing
  `chrome.scripting.executeScript` pattern; new button wiring.
- `extension/popup.html`: the new button + minor styles.
- No manifest changes — `activeTab` granted by the popup click covers the
  injection.

### Freeze steps (inside `freezePage`, after countdown)

1. **Kill pending timers** — probe `setTimeout` for the max id, then
   `clearTimeout`/`clearInterval` everything ≤ it (stops toast auto-hide and
   carousels; also stops libraries appending to the *new* body via timers).
2. **Sync ephemeral state → attributes** so the clone keeps it:
   input/textarea/select values and checked state.
3. **Record scroll positions** (window + every scrolled element, in document
   order) for restoration after the swap.
4. **Record Popover-API state** — elements matching `:popover-open` get their
   `getBoundingClientRect` + key computed styles noted so the clone can show
   them with inline styles (shown state is top-layer-internal, not cloned).
5. **Clone & swap** — `documentElement.cloneNode(true)` + `replaceWith`.
6. **Post-swap fixes on the clone**: copy canvas pixels (`drawImage`, paired
   by `querySelectorAll('canvas')` index), restore scroll positions, force-show
   popover elements (inline `position: fixed` at recorded rects, `popover`
   attribute removed), inject `* { animation-play-state: paused !important }`,
   add the frozen badge.

### Known limitations (documented in README)

- Shadow-DOM content is not cloned (web-component UIs lose those subtrees).
- `<video>` frames and cross-origin iframe state are lost (iframes reload).
- Pure CSS `:hover` styling is not preserved (out of scope per design Q&A).
- Canvas copy fails for tainted (cross-origin-drawn) canvases — skipped
  silently.

## Addendum: Unfreeze button (2026-07-09)

Approved follow-up. `freeze()` stashes `{ oldRoot, blocker }` on
`window.__figmashot_unfreeze__`; a popup **Unfreeze** button injects
`unfreezePage()`, which removes the click-blocker, swaps the original tree
back in (element listeners survive detachment, so the page comes back alive),
restores window + element scroll from the `data-figmashot-scroll` markers the
original tree still carries, cleans marker attributes, and clears the stash.
Best-effort by design: timers killed at freeze stay dead until a real reload.
Returns "unfrozen" / "not-frozen" so the popup can report status.

## Verification

Manual/browser-driven: on a page with a Radix-style dropdown (outside-click
dismiss on `document` capture phase), freeze while the dropdown is open, click
around the frozen page — dropdown must stay. Then activate the picker with a
minted captureId and capture the dropdown into a Figma file.
