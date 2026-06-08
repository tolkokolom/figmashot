const captureInput = document.getElementById("captureId");
const cspBypass = document.getElementById("cspBypass");
const button = document.getElementById("activate");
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

// This function is serialized and run in the page's MAIN world via chrome.scripting.
function activatePicker(captureId, useCspBypass) {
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
