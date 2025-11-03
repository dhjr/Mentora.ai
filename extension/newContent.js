import { getYoutubeTranscript } from "../getTranscript.js";
import { sendTranscriptToSupabase } from "../sendToSupabase.js";

let lastVideoId = null;
let pauseTimer = null;
let lastPlayTimestamp = 0;
let currentVideo = null;
const BASE_URL = "https://sand-recet-hackathon.onrender.com";

// Extract video ID from URL
function getCurrentVideoId() {
  const urlParams = new URLSearchParams(window.location.search);
  return urlParams.get("v");
}

// Extract API key from YouTube HTML
async function extractYoutubeApiKey(videoId) {
  const html = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0 Safari/537.36",
    },
  }).then((res) => res.text());

  const match = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/); // regex for innertube api key
  if (!match) throw new Error("INNERTUBE_API_KEY not found.");
  return match[1];
}

// Fetch captions (transcript) directly from YouTube and save as JSON file
async function fetchAndLogCaptions(videoId) {
  try {
    const apiKey = await extractYoutubeApiKey(videoId);

    // Get player response JSON (contains caption info)
    const watchHtml = await fetch(
      `https://www.youtube.com/watch?v=${videoId}`
    ).then((r) => r.text());
    const playerResponseMatch = watchHtml.match(
      /ytInitialPlayerResponse\s*=\s*(\{.*?\});/
    );
    if (!playerResponseMatch)
      throw new Error("Player response not found in HTML");

    const playerResponse = JSON.parse(playerResponseMatch[1]);
    const captionTracks =
      playerResponse.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!captionTracks || captionTracks.length === 0)
      throw new Error("No captions available for this video");

    // Pick first track (usually English)
    const captionUrl = captionTracks[0].baseUrl;

    // Fetch captions (XML format)
    const captionXml = await fetch(captionUrl).then((r) => r.text());
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(captionXml, "text/xml");

    // Convert XML nodes → JSON objects with text, start, and length
    const captions = [...xmlDoc.getElementsByTagName("text")].map((node) => ({
      text: node.textContent
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">"),
      start: parseFloat(node.getAttribute("start")),
      length: parseFloat(node.getAttribute("dur")) || 0,
    }));

    // Generate downloadable JSON file
    const blob = new Blob([JSON.stringify(captions, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${videoId}_captions.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error("❌ Failed to fetch captions:", err);
  }
}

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
  notification.style = `
		position: fixed;
		bottom: 20px;
		right: 20px;
		background: rgba(0,0,0,0.8);
		color: white;
		padding: 15px;
		border-radius: 5px;
		z-index: 10000;
		font-family: Arial, sans-serif;
		box-shadow: 0 4px 8px rgba(0,0,0,0.3);
	`;
  notification.innerHTML = `
		<div style="font-size: 16px; margin-bottom: 8px;">⏸️ Auto-Paused</div>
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
  panel.style = `
		position: fixed;
		top: 50px;
		right: 50px;
		width: 480px;
		max-height: 90vh;
		opacity: 95%;
		background: #273F4F;
		backdrop-filter: blur(10px);
		border: 2px solid black;
		border-radius: 12px;
		padding: 20px;
		z-index: 10001;
		overflow-y: auto;
		color: white;
		font-size: 16px;
	`;

  panel.innerHTML = `
		<div style="font-size: 22px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
			<strong>🧠 Learning Checkpoint</strong>
			<button id="yt-qa-close" style="border:none;background:none;font-size:24px; color:red;cursor:pointer;">🗙</button>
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
        qDiv.style =
          "margin-bottom: 24px; border-bottom: 1px solid #444; padding-bottom: 12px;";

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
					<div style="font-weight:bold; margin-bottom: 6px;">Q${q.id}: ${q.question}</div>
					<div>${optionsHtml}</div>
					<div style="margin-top: 6px; font-size: 14px; color: #ccc;"><em>Difficulty: ${q.difficulty}</em></div>
					<div id="explanation-${q.id}" style="margin-top:8px; display:none; background:#1a2c38; padding:10px; border-radius:6px; font-size:14px;"></div>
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
