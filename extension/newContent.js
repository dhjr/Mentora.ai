// Dynamically import helper modules
(async () => {
  const transcriptModule = await import(
    chrome.runtime.getURL("./getTranscript.js")
  );
  getYoutubeTranscript = transcriptModule.default;
})();

// ---- Variables and constants ----
let lastVideoId = null;
let pauseTimer = null;
let lastPlayTimestamp = 0;
let currentVideo = null;
const BASE_URL = "http://localhost:3000";

// ---- Utility: get current video ID ----
function getCurrentVideoId() {
  const url = new URL(window.location.href);
  return url.searchParams.get("v");
}

function safeClearTimer() {
  try {
    clearTimeout(pauseTimer);
  } catch (e) {
    console.warn("⚠️ Could not clear pause timer:", e);
  }
}

async function handleAutoPause(intervalMinutes, playbackPosition) {
  const videoId = getCurrentVideoId();
  if (!videoId) return;

  try {
    console.log("⏸️ Auto-paused at:", playbackPosition, "seconds");

    // 1️⃣ Fetch transcript
    const transcript = await getYoutubeTranscript(videoId, "en");
    console.log("🧠 Full transcript fetched:", transcript.length, "entries");

    // 2️⃣ Filter transcript up to current playback time
    const filteredTranscript = transcript.filter(
      (entry) => entry.start <= playbackPosition
    );
    console.log(
      `✂️ Trimmed transcript to ${
        filteredTranscript.length
      } entries (0s → ${playbackPosition.toFixed(2)}s)`
    );

    // 3️⃣ Send filtered data to Gemini endpoint
    const response = await fetch(`${BASE_URL}/api/gemini`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data: filteredTranscript,
      }),
    });

    if (!response.ok)
      throw new Error(`Gemini API failed: ${response.statusText}`);

    const result = await response.json();
    console.log("🤖 Gemini MCQs:", result.response);
    showFloatingPanel(result.response);
  } catch (error) {
    console.error("❌ Auto-pause Gemini processing failed:", error);
  }
}

// function showFloatingPanel() {
//   if (document.getElementById("yt-qa-panel")) return;

//   const panel = document.createElement("div");
//   panel.id = "yt-qa-panel";
//   panel.innerHTML = `
//     <div class="panel-header">
//       <strong>🧠 Learning Checkpoint</strong>
//       <button id="yt-qa-close">🗙</button>
//     </div>
//     <div id="yt-qa-questions">⏳ Loading questions...</div>
//   `;
//   document.body.appendChild(panel);

//   document.getElementById("yt-qa-close").onclick = () => panel.remove();

//   fetch(`${BASE_URL}/api/questions`)
//     .then((res) => res.json())
//     .then((data) => {
//       const container = document.getElementById("yt-qa-questions");
//       container.innerHTML = "";

//       if (!data.questions?.length) {
//         container.innerHTML = "<p>No questions found.</p>";
//         return;
//       }

//       data.questions.forEach((q) => {
//         const qDiv = document.createElement("div");
//         qDiv.classList.add("question-block");

//         const optionsHtml = q.options
//           .map(
//             (opt) => `
//               <label style="display:block;margin:4px 0;cursor:pointer;">
//                 <input type="radio" name="q${q.id}" value="${opt}" data-answer="${q.answer}" style="margin-right:8px;">
//                 ${opt}
//               </label>`
//           )
//           .join("");

//         qDiv.innerHTML = `
//           <div class="question-title">Q${q.id}: ${q.question}</div>
//           <div>${optionsHtml}</div>
//           <div class="difficulty">Difficulty: ${q.difficulty}</div>
//           <div id="explanation-${q.id}" class="explanation-box"></div>
//         `;

//         setTimeout(() => {
//           qDiv.querySelectorAll(`input[name="q${q.id}"]`).forEach((radio) => {
//             radio.addEventListener("change", () => {
//               const box = document.getElementById(`explanation-${q.id}`);
//               if (radio.value === radio.dataset.answer) {
//                 box.style.color = "#6afc94";
//                 box.innerHTML = `✅ Correct!<br>${q.explanation}`;
//               } else {
//                 box.style.color = "#ff8e8e";
//                 box.innerHTML = `❌ Incorrect.<br>💡 ${q.explanation}`;
//               }
//               box.style.display = "block";
//             });
//           });
//         }, 0);

//         container.appendChild(qDiv);
//       });
//     })
//     .catch((err) => {
//       console.error("Error loading questions:", err);
//       document.getElementById("yt-qa-questions").innerHTML =
//         "<p style='color:red;'>❌ Failed to load questions.</p>";
//     });
// }

function showFloatingPanel(mcqData) {
  // Remove existing panel if present
  const existing = document.getElementById("yt-qa-panel");
  if (existing) existing.remove();

  // Create base panel
  const panel = document.createElement("div");
  panel.id = "yt-qa-panel";
  panel.style.cssText = `
    position: fixed;
    top: 60px;
    right: 20px;
    width: 400px;
    max-height: 80vh;
    overflow-y: auto;
    background: #111;
    color: #fff;
    border-radius: 12px;
    padding: 16px;
    font-family: 'Montserrat', sans-serif;
    box-shadow: 0 0 15px rgba(0,0,0,0.4);
    z-index: 999999;
  `;

  // Header
  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <strong>🧠 Auto-Pause Quiz</strong>
      <button id="yt-qa-close" style="background:none;border:none;color:#fff;font-size:18px;cursor:pointer;">✕</button>
    </div>
  `;

  const container = document.createElement("div");
  panel.appendChild(container);
  document.body.appendChild(panel);

  document.getElementById("yt-qa-close").onclick = () => panel.remove();

  // If no data
  if (!mcqData || !Array.isArray(mcqData) || mcqData.length === 0) {
    container.innerHTML = "<p>No questions generated.</p>";
    return;
  }

  // Render each question
  mcqData.forEach((q) => {
    const block = document.createElement("div");
    block.style.marginBottom = "14px";
    block.innerHTML = `
      <div style="font-weight:600;margin-bottom:6px;">Q${q.id}: ${
      q.question
    }</div>
      ${q.options
        .map(
          (opt) => `
          <label style="display:block;margin:4px 0;cursor:pointer;">
            <input type="radio" name="q${q.id}" value="${opt}" data-answer="${q.answer}" style="margin-right:8px;">
            ${opt}
          </label>`
        )
        .join("")}
      <div id="explanation-${
        q.id
      }" style="display:none;margin-top:4px;padding:6px;border-radius:6px;font-size:13px;"></div>
    `;
    container.appendChild(block);

    // Add event listener for answer checking
    block.querySelectorAll(`input[name="q${q.id}"]`).forEach((radio) => {
      radio.addEventListener("change", () => {
        const box = document.getElementById(`explanation-${q.id}`);
        if (radio.value === radio.dataset.answer) {
          box.style.color = "#6afc94";
          box.innerHTML = "✅ Correct!";
        } else {
          box.style.color = "#ff8e8e";
          box.innerHTML = `❌ Incorrect. Correct answer: <b>${radio.dataset.answer}</b>`;
        }
        box.style.display = "block";
      });
    });
  });
}

function startPauseTimer(intervalMs) {
  safeClearTimer();
  console.log("⏳ Starting new pause timer for", intervalMs / 1000, "seconds");

  pauseTimer = setTimeout(async () => {
    currentVideo = document.querySelector("video"); // Refresh reference
    if (!currentVideo) return console.warn("⚠️ No video element found");
    if (currentVideo.paused) return console.log("▶️ Already paused, skipping");

    // Try to pause the video
    currentVideo.pause();
    await new Promise((r) => setTimeout(r, 100)); // allow DOM update

    // Fallback in case pause() fails
    if (!currentVideo.paused) {
      console.log("🔁 Fallback: clicking YouTube play/pause button");
      document.querySelector(".ytp-play-button")?.click();
    }

    console.log("⏸️ Video paused at", currentVideo.currentTime);

    const intervalMinutes = intervalMs / 60000;
    await handleAutoPause(intervalMinutes, currentVideo.currentTime);
  }, intervalMs);
}

// ---- Video Event Handlers ----
function handleVideoPlay() {
  safeClearTimer();
  lastPlayTimestamp = Date.now();

  chrome.storage.local.get(["pauseInterval", "extensionEnabled"], (data) => {
    if (!data.pauseInterval) return;

    const intervalMs = data.pauseInterval * 60000;
    console.log(
      "▶️ Video playing — next auto-pause in",
      intervalMs / 1000,
      "seconds"
    );
    startPauseTimer(intervalMs);
  });
}

function handleVideoPause() {
  console.log("⏸️ Video manually paused — timer cleared");
  safeClearTimer();
}

// ---- Video Setup ----
function setupVideoListeners() {
  if (!currentVideo) return;

  // Remove any previous listeners to avoid duplicates
  currentVideo.removeEventListener("play", handleVideoPlay);
  currentVideo.removeEventListener("pause", handleVideoPause);

  currentVideo.addEventListener("play", handleVideoPlay);
  currentVideo.addEventListener("pause", handleVideoPause);
}

// ---- Monitor SPA navigation ----
function monitorVideoChanges() {
  const videoId = getCurrentVideoId();
  const videoEl = document.querySelector("video");

  // Detect new video (YouTube SPA)
  if (videoId && videoId !== lastVideoId) {
    console.log("🎬 New video detected:", videoId);
    lastVideoId = videoId;

    safeClearTimer();
    currentVideo = videoEl;
    if (currentVideo) setupVideoListeners();
  }

  // If the <video> element was replaced in DOM
  if (videoEl && videoEl !== currentVideo) {
    console.log("♻️ Video element replaced — updating reference");
    currentVideo = videoEl;
    setupVideoListeners();
  }
}

// Keep checking for video changes (YouTube’s dynamic navigation)
setInterval(monitorVideoChanges, 1000);

// ---- Init ----
currentVideo = document.querySelector("video");
if (currentVideo) {
  setupVideoListeners();
  if (!currentVideo.paused) handleVideoPlay();
}

// ---- Storage change listener ----
chrome.storage.onChanged.addListener((changes) => {
  if (changes.pauseInterval || changes.extensionEnabled) {
    if (currentVideo && !currentVideo.paused) {
      try {
        clearTimeout(pauseTimer);
      } catch (e) {
        console.warn("⚠️ Could not clear pause timer:", e);
      }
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

      // Step 1: Get transcript
      console.log("🧠 Fetching transcript...");
      const transcript = await getYoutubeTranscript(videoId, "en");
      console.log("✅ Transcript obtained:", transcript.slice(0, 3), "...");

      // Step 2: Send transcript to Gemini API
      console.log("📤 Sending transcript to Gemini endpoint...");
      const response = await fetch(`${BASE_URL}/api/gemini`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: filteredTranscript,
        }),
      });

      if (!response.ok) throw new Error(`Gemini API error: ${response.status}`);

      const result = await response.json();

      // Step 3: Log output to console
      console.log("🤖 Gemini Response:", result.response);

      sendResponse({ success: true, result: result.response });
    } catch (err) {
      console.error("❌ Error fetching transcript or Gemini data:", err);
      sendResponse({ success: false, error: err.message });
    }
  }

  if (message.type === "INTERVAL_CHANGED") {
    chrome.storage.local.get(["pauseInterval"], (data) => {
      safeClearTimer();
      if (currentVideo && !currentVideo.paused) {
        startPauseTimer(data.pauseInterval * 60000);
      }
    });
  }
  return true; // keep sendResponse alive for async
});
