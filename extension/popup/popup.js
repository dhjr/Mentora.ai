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

    chrome.storage.local.set({ pauseInterval: interval }, () => {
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
