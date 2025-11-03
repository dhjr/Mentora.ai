let getYoutubeTranscript, sendTranscriptToSupabase;

(async () => {
  const transcriptModule = await import(
    chrome.runtime.getURL("../getTranscript.js")
  );
  const supabaseModule = await import(
    chrome.runtime.getURL("../sendToSupabase.js")
  );
  getYoutubeTranscript = transcriptModule.getYoutubeTranscript;
  sendTranscriptToSupabase = supabaseModule.sendTranscriptToSupabase;
})();

let lastVideoId = null;
let pauseTimer = null;
let lastPlayTimestamp = 0;
let currentVideo = null;
const BASE_URL = "http://localhost:3000";

document.getElementById("execute").addEventListener("click", async () => {
  try {
    console.log("▶️ Fetching transcript...");

    // 1️⃣ Extract video ID from current URL
    const url = new URL(window.location.href);
    const videoId = url.searchParams.get("v");

    if (!videoId) {
      alert("❌ No video ID found in URL.");
      return;
    }

    // 2️⃣ Get transcript
    const transcript = await getYoutubeTranscript(videoId, "en");
    console.log("✅ Transcript obtained:", transcript);

    // 3️⃣ Send to Supabase
    console.log("📤 Sending to Supabase...");
    const response = await sendTranscriptToSupabase(transcript);

    console.log("✅ Supabase response:", response);
  } catch (err) {
    console.error("❌ Error during execution:", err);
  }
});

// Send pause event to backend
function sendPauseEventToServer(videoId, intervalMinutes, playbackPosition) {
  console.log("📡 Sending pause event:", {
    videoId,
    intervalMinutes,
    playbackPosition,
  });

  fetch(`${BASE_URL}/api/pause-event`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      videoId,
      interval: intervalMinutes,
      pauseTime: playbackPosition,
    }),
  })
    .then((res) => res.json())
    .then((data) => {
      console.log("✅ Pause event recorded:", data);
    })
    .catch((err) => {
      console.error("❌ Error sending pause event:", err);
    });
}

// Show notification + reflection panel
function showPauseNotification(minutes) {
  const notification = document.createElement("div");
  notification.id = "notification";
  notification.innerHTML = `
  <div class="title">⏸️ Auto-Paused</div>
  <div>Video paused after ${minutes} minutes</div>
`;
  document.body.appendChild(notification);

  setTimeout(() => {
    notification.style.transition = "opacity 0.5s";
    notification.style.opacity = "0";
    setTimeout(() => notification.remove(), 500);
  }, 3000);

  showFloatingPanel();
}

// Show reflection questions
function showFloatingPanel() {
  if (document.getElementById("yt-qa-panel")) return;

  const panel = document.createElement("div");
  panel.id = "yt-qa-panel";
  panel.innerHTML = `
  <div class="panel-header">
    <strong>🧠 Learning Checkpoint</strong>
    <button id="yt-qa-close">🗙</button>
  </div>
  <div id="yt-qa-questions">⏳ Loading questions...</div>
`;
  document.body.appendChild(panel);

  document.getElementById("yt-qa-close").onclick = () => panel.remove();

  fetch(`${BASE_URL}/api/questions`)
    .then((res) => res.json())
    .then((data) => {
      const container = document.getElementById("yt-qa-questions");
      container.innerHTML = "";

      if (!data.questions || data.questions.length === 0) {
        container.innerHTML = "<p>No questions found.</p>";
        return;
      }

      data.questions.forEach((q) => {
        const qDiv = document.createElement("div");
        qDiv.classList.add("question-block");

        const optionsHtml = q.options
          .map(
            (opt, i) => `
						<label style="display:block;margin:4px 0;cursor:pointer;">
							<input type="radio" name="q${q.id}" value="${opt}" data-answer="${q.answer}" style="margin-right:8px;">
							${opt}
						</label>`
          )
          .join("");

        qDiv.innerHTML = `
					<div class="question-title">Q${q.id}: ${q.question}</div>
					<div>${optionsHtml}</div>
					<div class="difficulty">Difficulty: ${q.difficulty}</div>
					<div id="explanation-${q.id}" class="explanation-box"></div>
				`;

        setTimeout(() => {
          qDiv.querySelectorAll(`input[name="q${q.id}"]`).forEach((radio) => {
            radio.addEventListener("change", () => {
              const explanationBox = document.getElementById(
                `explanation-${q.id}`
              );
              if (radio.value === radio.dataset.answer) {
                explanationBox.style.display = "block";
                explanationBox.style.color = "#6afc94";
                explanationBox.innerHTML = `✅ Correct!<br>${q.explanation}`;
              } else {
                explanationBox.style.display = "block";
                explanationBox.style.color = "#ff8e8e";
                explanationBox.innerHTML = `❌ Incorrect.<br>💡 ${q.explanation}`;
              }
            });
          });
        }, 0);

        container.appendChild(qDiv);
      });
    })
    .catch((err) => {
      console.error("Error loading questions:", err);
      document.getElementById("yt-qa-questions").innerHTML =
        "<p style='color:red;'>❌ Failed to load questions.</p>";
    });
}

// Pause logic
function startPauseTimer(intervalMs) {
  clearTimeout(pauseTimer);
  pauseTimer = setTimeout(() => {
    if (currentVideo && !currentVideo.paused) {
      const intervalMinutes = intervalMs / 60000;
      const playbackPosition = currentVideo.currentTime;

      currentVideo.pause();
      showPauseNotification(intervalMinutes);

      const videoId = getCurrentVideoId();
      if (videoId)
        sendPauseEventToServer(videoId, intervalMinutes, playbackPosition);
    }
  }, intervalMs);
}

// Setup video event listeners
function setupVideoListeners() {
  if (!currentVideo) return;

  currentVideo.removeEventListener("play", handleVideoPlay);
  currentVideo.removeEventListener("pause", handleVideoPause);

  currentVideo.addEventListener("play", handleVideoPlay);
  currentVideo.addEventListener("pause", handleVideoPause);
}

function handleVideoPlay() {
  lastPlayTimestamp = Date.now();
  chrome.storage.local.get(["pauseInterval", "extensionEnabled"], (data) => {
    if (data.extensionEnabled && data.pauseInterval) {
      startPauseTimer(data.pauseInterval * 60000);
    }
  });
}

function handleVideoPause() {
  clearTimeout(pauseTimer);
}

// Watch for SPA URL changes
function monitorVideoChanges() {
  const currentId = getCurrentVideoId();

  if (currentId && currentId !== lastVideoId) {
    lastVideoId = currentId;
    // sendVideoIdToServer(currentId);
    clearTimeout(pauseTimer);

    currentVideo = document.querySelector("video");
    if (currentVideo) {
      setupVideoListeners();
      if (!currentVideo.paused) handleVideoPlay();
    }
  }
}

// Setup on load
currentVideo = document.querySelector("video");
if (currentVideo) {
  setupVideoListeners();
  if (!currentVideo.paused) handleVideoPlay();
}

setInterval(monitorVideoChanges, 1000);

// Chrome storage listener (toggle / interval change)
chrome.storage.onChanged.addListener((changes) => {
  if (changes.pauseInterval || changes.extensionEnabled) {
    if (currentVideo && !currentVideo.paused) {
      clearTimeout(pauseTimer);
      if (changes.extensionEnabled?.newValue !== false) {
        chrome.storage.local.get(["pauseInterval"], (data) => {
          const elapsed = Date.now() - lastPlayTimestamp;
          const remaining = data.pauseInterval * 60000 - elapsed;

          if (remaining > 0) {
            startPauseTimer(remaining);
          } else {
            currentVideo.pause();
            startPauseTimer(data.pauseInterval * 60000);
          }
        });
      }
    }
  }
});

// Manual update (from popup)
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "INTERVAL_CHANGED") {
    if (currentVideo && !currentVideo.paused) {
      clearTimeout(pauseTimer);
      chrome.storage.local.get(
        ["pauseInterval", "extensionEnabled"],
        (data) => {
          if (data.extensionEnabled && data.pauseInterval) {
            const elapsed = Date.now() - lastPlayTimestamp;
            const remaining = data.pauseInterval * 60000 - elapsed;

            if (remaining > 0) {
              startPauseTimer(remaining);
            } else {
              currentVideo.pause();
              startPauseTimer(data.pauseInterval * 60000);
            }
          }
        }
      );
    }
  }

  // ✅ Add this part to handle Execute button
  if (message.type === "EXECUTE_FETCH_CAPTIONS") {
    const videoId = getCurrentVideoId(); // a helper that returns the current YouTube video ID
    if (videoId) {
      console.log("🎬 Executing caption fetch for video:", videoId);
      fetchAndLogCaptions(videoId); // runs the caption-fetching function from Step 1
    } else {
      console.warn("⚠️ No video detected on this page.");
    }
  }
});

chrome.runtime.onMessage.addListener(async (message, sender, sendResponse) => {
  if (message.type === "FETCH_TRANSCRIPT") {
    console.log("📩 Message received from popup");

    try {
      const url = window.location.href;
      const videoId = new URLSearchParams(new URL(url).search).get("v");
      const transcript = await getYoutubeTranscript(videoId);

      console.log("✅ Transcript:", transcript);
      sendResponse({ success: true, transcript });
    } catch (err) {
      console.error("❌ Error fetching transcript:", err);
      sendResponse({ success: false, error: err.message });
    }
  }

  // Return true to keep the channel open for async sendResponse
  return true;
});
