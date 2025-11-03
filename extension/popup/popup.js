document.addEventListener("DOMContentLoaded", () => {
  const executeBtn = document.getElementById("execute");
  if (!executeBtn) return;
  executeBtn.addEventListener("click", async () => {
    console.log("▶️ Execute clicked");

    // Send a message to the content script running on the current tab
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    chrome.tabs.sendMessage(tab.id, { type: "FETCH_TRANSCRIPT" });
  });

  // Interval part (unchanged)
  chrome.storage.local.get(["pauseInterval"], (res) => {
    document.getElementById("intervalInput").value = res.pauseInterval || 0.02;
  });

  document.getElementById("saveIntervalBtn").addEventListener("click", () => {
    const interval = parseFloat(document.getElementById("intervalInput").value);

    if (isNaN(interval) || interval < 0.02) {
      alert("Please enter a valid number (minimum 0.02 minute)");
      return;
    }

    chrome.storage.local.set({ pauseInterval: interval }, () => {
      alert(`✅ Auto-pause interval set to ${interval} minutes`);
      chrome.storage.local.set({ extensionEnabled: true });

      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]?.id) {
          chrome.tabs.sendMessage(tabs[0].id, {
            type: "INTERVAL_CHANGED",
            interval,
          });
        }
      });
    });
  });
});
