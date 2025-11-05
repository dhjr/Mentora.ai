function setDataComp(msg, type) {
  const data = document.getElementById("dataComp");
  if (type == "error") {
    setErrorStyle();
  } else {
    setInfoStyle();
  }

  data.textContent = `${msg}`;
  data.style.display = "block";
}

function clearDataComp() {
  const data = document.getElementById("dataComp");
  data.textContent = "";
  data.style.display = "none";
}

function setInfoStyle() {
  const data = document.getElementById("dataComp");
  data.style.border = "2px solid green";
  data.style.background = "green";
  data.style.color = "white";
}

function setErrorStyle() {
  const data = document.getElementById("dataComp");
  data.style.border = "2px solid red";
  data.style.background = "red";
  data.style.color = "black";
}

document.addEventListener("DOMContentLoaded", () => {
  // ---- Load saved interval ----
  chrome.storage.local.get(["pauseInterval"], (res) => {
    document.getElementById("intervalInput").value = res.pauseInterval || 0.02;
  });

  // ---- Save interval ----
  document.getElementById("saveIntervalBtn").addEventListener("click", () => {
    const interval = parseFloat(document.getElementById("intervalInput").value);

    if (isNaN(interval) || interval < 0.02) {
      setDataComp("Enter a valid number! (minimum 0.02)", "error");
      return;
    } else {
      setDataComp(`Interval set to ${interval} minutes! Happy learning`, "info");
    }

    chrome.storage.local.set({
      pauseInterval: interval,
      extensionEnabled: true,
    });

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tabId = tabs?.[0]?.id;
      if (!tabId) {
        setDataComp("Could not find active tab.", "error");
        return;
      }

      try {
        chrome.scripting.executeScript(
          {
            target: { tabId },
            func: () => {
              const v = document.querySelector("video");
              return v ? v.currentTime : null;
            },
          },
          (injectionResults) => {
            const resObj = injectionResults?.[0];
            const baseTime = resObj?.result ?? null;

            if (baseTime === null) {
              setDataComp("No video found on page. Interval saved anyway.", "error");
              chrome.storage.local.set({ pauseBaseTime: null });
              chrome.tabs.sendMessage(tabId, {
                type: "INTERVAL_CHANGED",
                interval,
                baseTime: null,
              });
              return;
            }

            chrome.storage.local.set({ pauseBaseTime: baseTime }, () => {
              chrome.tabs.sendMessage(tabId, {
                type: "INTERVAL_CHANGED",
                interval,
                baseTime,
              });
            });
          }
        );
      } catch (e) {
        console.error("Error executing script to fetch video time:", e);
        setDataComp("Failed to read video time. Interval saved anyway.", "error");
        chrome.tabs.sendMessage(tabId, {
          type: "INTERVAL_CHANGED",
          interval,
          baseTime: null,
        });
      }
    });
  });

  // ---- Toggle button logic ----
  const toggleBtn = document.getElementById("pauseToggle");

  chrome.storage.local.get("extensionEnabled", (res) => {
    const enabled = res.extensionEnabled ?? true;
    toggleBtn.checked = enabled;
  });

  toggleBtn.addEventListener("change", (e) => {
    const enabled = e.target.checked;

    chrome.storage.local.set({ extensionEnabled: enabled }, () => {
      console.log(`Extension ${enabled ? "enabled" : "disabled"}`);

      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]?.id) {
          chrome.tabs.sendMessage(tabs[0].id, {
            type: "TOGGLE_EXTENSION",
            enabled,
          });
        }
      });
    });
  });
});
