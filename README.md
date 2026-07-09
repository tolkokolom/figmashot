# Figmashot

A tiny **local Chrome extension** that captures any element on any web page straight into your Figma file — using Figma's official html-to-design capture mechanism.

You point it at a `captureId` (a single-use token tied to a target Figma file), click an element on the page, and it lands in Figma.

---

## How it works (30-second version)

- Figma's MCP / html-to-design feature can capture a DOM element into a Figma file. Each capture session has a single-use **`captureId`**.
- This extension is a clean popup that takes a `captureId`, flips the current page into "picker" mode, and loads Figma's `capture.js`. You hover + click the element you want.
- The `captureId` itself is minted via the **Figma MCP** — either through the bundled `/figmashot` Claude Code command, or by calling the MCP directly.

```
[ Figma MCP ] --mints--> captureId --paste--> [ Figmashot extension ] --click element--> [ your Figma file ]
```

---

## Prerequisites

- **Google Chrome** (or any Chromium browser).
- **Figma desktop app running, with the Figma MCP plugin enabled.** This is where captures land. Without it, the capture has nowhere to go.

---

## 1. Install the extension (1 minute)

1. Download or clone this repo.
2. Open `chrome://extensions`.
3. Toggle **Developer mode** (top-right).
4. Click **Load unpacked**.
5. Select the **`extension/`** folder from this repo.

The Figmashot action appears in your toolbar (under the puzzle-piece menu — there's no custom icon, so pin it for quick access).

---

## 2. Get a `captureId`

You need a fresh, single-use `captureId` for **each** capture, tied to the Figma file you want things to land in. Pick whichever route fits you:

### Option A — Claude Code command (easiest if you use Claude Code)

1. Install the bundled command: copy `skill/figmashot/` into either
   - `~/.claude/skills/figmashot/` (available everywhere), or
   - a project's `.claude/skills/figmashot/` (project-scoped).
2. Make sure the **Figma MCP** server is connected in Claude Code.
3. Run:
   ```
   /figmashot <your-figma-file-url>
   ```
   Claude mints a `captureId` and prints it for you to copy.

### Option B — Figma MCP directly

If you drive the Figma MCP yourself (any MCP client), call `generate_figma_design` with:

- `outputMode: "existingFile"`
- your `fileKey` (from the Figma URL: `figma.com/design/{fileKey}/...`)
- optional `nodeId` (from `?node-id={nodeId}` in the URL; convert `-` to `:`)

The response includes the `captureId`. (Use `outputMode: "newFile"` to land into a brand-new file instead.)

---

## 3. Capture an element

1. Navigate to any page you want to grab from.
2. Click the **Figmashot** toolbar icon.
3. Paste the `captureId` → click **Activate picker**.
4. The **"Select an element to capture"** toolbar appears at the top of the page.
5. Hover (elements highlight) → click the one you want → it lands in your Figma file.

The popup remembers your last `captureId` for convenience, but **each ID is single-use** — mint a fresh one per capture.

---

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
5. Click **Unfreeze** in the popup to bring the live page back — the original
   DOM (with all its event listeners and framework state) is swapped back in,
   scroll positions included. One caveat: timers killed at freeze time stay
   dead (interval-driven polling/carousels stop ticking), so reload instead
   when you want a fully clean state.

**What freezing can't preserve:**

- Shadow-DOM content (web components render empty — `cloneNode` can't see
  shadow roots).
- `<video>` frames and cross-origin iframe state (iframes reload).
- Pure CSS `:hover` styling — it un-applies when the mouse leaves; only
  JS-driven tooltips survive.
- Canvas pixels drawn from cross-origin images (tainted canvases stay blank).

---

## CSP bypass

Some sites send a strict `Content-Security-Policy: script-src` header that blocks loading external scripts. Tick **CSP bypass** in the popup to load Figma's capture script via `fetch` + indirect `eval` instead of a `<script src>` tag — the page never sees an external script load.

What this still **can't** bypass:

- `connect-src` blocking the upload to `mcp.figma.com` — the script runs, but the captured DOM has nowhere to go. No in-page workaround exists.
- Some browsers' Trusted Types policies (rare).

---

## Bookmarklet alternative (no extension)

The exact same logic also works as a bookmarklet if you'd rather not install anything. Replace `CAPTURE_ID` with your minted id, then save it as a bookmark's URL:

**Standard:**

```js
javascript:(function(){var id='CAPTURE_ID';location.hash='figmacapture='+id+'&figmaendpoint='+encodeURIComponent('https://mcp.figma.com/mcp/capture/'+id+'/submit')+'&figmaselector=*';var s=document.createElement('script');s.src='https://mcp.figma.com/mcp/html-to-design/capture.js';document.head.appendChild(s);})();
```

**CSP-bypass variant:**

```js
javascript:(function(){var id='CAPTURE_ID';location.hash='figmacapture='+id+'&figmaendpoint='+encodeURIComponent('https://mcp.figma.com/mcp/capture/'+id+'/submit')+'&figmaselector=*';fetch('https://mcp.figma.com/mcp/html-to-design/capture.js').then(function(r){return r.text();}).then(function(t){(0,eval)(t);});})();
```

---

## Privacy & safety

- The extension stores nothing beyond your last `captureId` (in `chrome.storage.local`, purely for convenience). It transmits nothing except what Figma's own `capture.js` sends.
- A capture grabs **whatever the browser currently sees** — including auth-gated / private content. Be mindful before pushing private pages into a shared Figma file.
- A `captureId` is tied to a specific Figma file. Don't paste captureIds (or share bookmarklets containing them) publicly — they reference your file.

---

## Limitations

- **Single-use `captureId`** — mint a fresh one per capture. (After the first capture completes, Figma's in-page toolbar can auto-mint follow-up IDs.)
- **Strict `connect-src` CSP** can block the upload to `mcp.figma.com` with no in-page workaround.
- Requires the **Figma desktop app + MCP plugin** running.

---

## Files

| Path | What it is |
|------|------------|
| `extension/manifest.json` | MV3 manifest — `activeTab` + `scripting` + `storage` permissions |
| `extension/popup.html` | The popup UI (captureId input, CSP-bypass checkbox, Activate + Freeze buttons) |
| `extension/popup.js` | Reads the captureId and injects the picker / freeze into the page's MAIN world |
| `test/fixture.html` | Local test page with dismissible UI for exercising the freeze feature |
| `skill/figmashot/SKILL.md` | Optional `/figmashot` Claude Code command for minting captureIds |

---

## License

[MIT](LICENSE)
