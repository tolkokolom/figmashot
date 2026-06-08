---
name: figmashot
description: Mint a Figma capture ID for use with the local Figmashot Chrome extension
---

# Figmashot

Mint a fresh `captureId` for a target Figma file so the user can paste it into the **Figmashot Chrome extension** (the `extension/` folder of this repo) and capture any page element into Figma.

## Usage

```
/figmashot                  # Asks for Figma URL, mints a captureId
/figmashot <figma-url>      # Mints a captureId for that Figma file/node
```

## How it works

Each `captureId` from Figma's MCP is single-use. The extension handles all the in-page work (setting hash params, injecting `capture.js`, picker UI, optional CSP bypass). This skill only mints the ID.

1. User runs the command
2. Skill mints a fresh `captureId` for the target Figma file
3. User pastes the `captureId` into the Figmashot extension popup, clicks **Activate picker**, clicks an element
4. Skill polls until the capture completes, then confirms

## Steps

1. **Parse the Figma URL**
   - Extract `fileKey` and (if present) `nodeId` from the URL.
   - URL formats: `figma.com/design/{fileKey}/...?node-id={nodeId}` (convert `-` to `:` in nodeId).
   - If no URL is provided, ask the user for one. Default Figma file may be in user memory.

2. **Generate a captureId**
   - Call `mcp__plugin_figma_figma__generate_figma_design` with `outputMode: "existingFile"`, the `fileKey`, and `nodeId` if present.
   - Capture the returned `captureId`.
   - For a brand new Figma file, use `outputMode: "newFile"` instead.

3. **Output the captureId**
   - Print the `captureId` in a fenced code block so it's easy to copy.
   - Remind the user: open the Figmashot extension popup → paste → **Activate picker** → click element. Tick **CSP bypass** if the standard injection fails silently.

4. **Poll for completion**
   - Ask the user to tell you when they've clicked an element.
   - Once they confirm, poll `generate_figma_design` with the `captureId` every 5 seconds (up to 10 attempts) until status is `completed`.
   - On completion, share the Figma file link.
   - If polling times out, troubleshoot: is Figma desktop running with the MCP plugin? Did the CSP bypass need to be ticked? Did `mcp.figma.com` get blocked by `connect-src`?

## Extension reference

- Install: `chrome://extensions` → Developer mode → Load unpacked → select the `extension/` folder of this repo
- See the repo `README.md` for full setup details
- The extension remembers the last captureId in `chrome.storage.local`, but each ID is single-use — mint a fresh one per capture

## Limitations

- **Strict CSP `connect-src`:** the extension can bypass `script-src`, but if the site's CSP blocks POSTs to `mcp.figma.com`, the upload silently fails. No in-page workaround.
- **Auth-gated content:** the script captures whatever the browser sees — be mindful before pushing private content to a shared Figma file.
- **Single-use captureId:** re-run the skill for each new capture. (After the first capture completes, Figma's in-page capture toolbar can also auto-mint new IDs for follow-up captures.)

## Notes

- The Figma MCP plugin must be running in the Figma desktop app for the capture to land in the file.
- `generate_figma_design` works with both `localhost` dev servers and external URLs.
