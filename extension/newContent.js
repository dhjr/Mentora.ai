let getYoutubeTranscript, sendTranscriptToSupabase;

// Dynamically import helper modules
(async () => {
  const transcriptModule = await import(
    chrome.runtime.getURL("./getTranscript.js")
  );
  const supabaseModule = await import(
    chrome.runtime.getURL("./sendToSupabase.js")
  );
  getYoutubeTranscript = transcriptModule.default;
  sendTranscriptToSupabase = supabaseModule.sendTranscriptToSupabase;
})();

// ---- Variables and constants ----
let lastVideoId = null;
let pauseTimer = null;
let lastPlayTimestamp = 0;
let currentVideo = null;
const BASE_URL = "http://localhost:3000";

// ❌ REMOVED this — popup button isn't in page DOM
// document.getElementById("execute").addEventListener(...);

// ---- Utility: get current video ID ----
function getCurrentVideoId() {
  const url = new URL(window.location.href);
  return url.searchParams.get("v");
}

// ---- Pause event logic ----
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
    .then((data) => console.log("✅ Pause event recorded:", data))
    .catch((err) => console.error("❌ Error sending pause event:", err));
}

// ---- UI helpers ----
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

      if (!data.questions?.length) {
        container.innerHTML = "<p>No questions found.</p>";
        return;
      }

      data.questions.forEach((q) => {
        const qDiv = document.createElement("div");
        qDiv.classList.add("question-block");

        const optionsHtml = q.options
          .map(
            (opt) => `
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
              const box = document.getElementById(`explanation-${q.id}`);
              if (radio.value === radio.dataset.answer) {
                box.style.color = "#6afc94";
                box.innerHTML = `✅ Correct!<br>${q.explanation}`;
              } else {
                box.style.color = "#ff8e8e";
                box.innerHTML = `❌ Incorrect.<br>💡 ${q.explanation}`;
              }
              box.style.display = "block";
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

// ---- Pause logic ----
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

// ---- Video event handlers ----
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

// ---- Monitor SPA navigation ----
function monitorVideoChanges() {
  const currentId = getCurrentVideoId();
  if (currentId && currentId !== lastVideoId) {
    lastVideoId = currentId;
    clearTimeout(pauseTimer);

    currentVideo = document.querySelector("video");
    if (currentVideo) {
      setupVideoListeners();
      if (!currentVideo.paused) handleVideoPlay();
    }
  }
}

// ---- Init ----
currentVideo = document.querySelector("video");
if (currentVideo) {
  setupVideoListeners();
  if (!currentVideo.paused) handleVideoPlay();
}

setInterval(monitorVideoChanges, 1000);

// ---- Storage change listener ----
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

// ---- Message listener from popup ----
chrome.runtime.onMessage.addListener(async (message, sender, sendResponse) => {
  if (message.type === "FETCH_TRANSCRIPT") {
    console.log("📩 Popup requested transcript fetch");

    try {
      const videoId = getCurrentVideoId();
      if (!videoId) throw new Error("No video ID found");

      const transcript = await getYoutubeTranscript(videoId, "en");
      console.log("✅ Transcript obtained:", transcript);

      // Optionally send to Supabase
      // const response = await sendTranscriptToSupabase(transcript);
      // console.log("✅ Supabase response:", response);

      sendResponse({ success: true, transcript });
    } catch (err) {
      console.error("❌ Error fetching transcript:", err);
      sendResponse({ success: false, error: err.message });
    }
  }

  return true; // keep sendResponse alive
});
