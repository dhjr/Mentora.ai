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
  // Interval part (unchanged)
  chrome.storage.local.get(["pauseInterval"], (res) => {
    document.getElementById("intervalInput").value = res.pauseInterval || 0.02;
  });

  document.getElementById("saveIntervalBtn").addEventListener("click", () => {
    const interval = parseFloat(document.getElementById("intervalInput").value);

    if (isNaN(interval) || interval < 0.02) {
      setDataComp("Enter a valid number!(minimum 0.02)", "error");
      return;
    } else {
      setDataComp(
        `Interval set to ${interval} minutes! Happy learning`,
        "info"
      );
    }

    // Store interval immediately
    // We'll also store baseTime after we retrieve it from the page
    chrome.storage.local.set({
      pauseInterval: interval,
      extensionEnabled: true,
    });

    // Query active tab and fetch current video time from the page context
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tabId = tabs?.[0]?.id;
      if (!tabId) {
        setDataComp("Could not find active tab.", "error");
        return;
      }

      // Execute a small script inside the page to obtain video.currentTime
      try {
        chrome.scripting.executeScript(
          {
            target: { tabId },
            func: () => {
              const v = document.querySelector("video");
              // return null if no video element
              return v ? v.currentTime : null;
            },
          },
          (injectionResults) => {
            // injectionResults is an array; check result
            const resObj = injectionResults?.[0];
            const baseTime = resObj?.result ?? null;

            if (baseTime === null) {
              // No video found on page — still send interval, but show warning
              setDataComp(
                "No video found on page. Interval saved anyway.",
                "error"
              );
              // also persist baseTime as null so content script can handle it
              chrome.storage.local.set({ pauseBaseTime: null });
              // send message without baseTime (content script can query video itself)
              chrome.tabs.sendMessage(tabId, {
                type: "INTERVAL_CHANGED",
                interval,
                baseTime: null,
              });
              return;
            }

            // Persist base time and notify content script
            chrome.storage.local.set({ pauseBaseTime: baseTime }, () => {
              chrome.tabs.sendMessage(tabId, {
                type: "INTERVAL_CHANGED",
                interval,
                baseTime, // seconds
              });
            });
          }
        );
      } catch (e) {
        console.error("Error executing script to fetch video time:", e);
        setDataComp(
          "Failed to read video time. Interval saved anyway.",
          "error"
        );
        // fallback: just send interval without baseTime
        chrome.tabs.sendMessage(tabId, {
          type: "INTERVAL_CHANGED",
          interval,
          baseTime: null,
        });
      }
    });
  });
});

// document.getElementById("saveIntervalBtn").addEventListener("click", () => {
//   const interval = parseFloat(document.getElementById("intervalInput").value);

//   if (isNaN(interval) || interval < 0.02) {
//     setDataComp("Enter a valid number!(minimum 0.02)", "error");
//     return;
//   } else {
//     setDataComp(
//       `Interval set to ${interval} minutes! Happy learning`,
//       "info"
//     );
//   }

//   chrome.storage.local.set({ pauseInterval: interval }, () => {
//     chrome.storage.local.set({ extensionEnabled: true });

//     chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
//       if (tabs[0]?.id) {
//         chrome.tabs.sendMessage(tabs[0].id, {
//           type: "INTERVAL_CHANGED",
//           interval,
//         });
//       }
//     });
//   });
// });
