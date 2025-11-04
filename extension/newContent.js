// --- Global function reference ---
let getYoutubeTranscript;

// --- Load transcript helper (only once) ---
const transcriptReady = (async () => {
  try {
    const mod = await import(chrome.runtime.getURL("getTranscript.js"));
    getYoutubeTranscript = mod.default;
    console.log("✅ Transcript module loaded");
  } catch (err) {
    console.error("❌ Failed to load transcript module:", err);
  }
})();

let parseGeminiOutput, renderQuestions;

(async () => {
  const quizModule = await import(chrome.runtime.getURL("quiz.js"));
  // Correctly access named exports:
  parseGeminiOutput = quizModule.parseGeminiOutput;
  renderQuestions = quizModule.renderQuestions;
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
/**
 * Fetch transcript for the current video and return entries up to playbackPosition (seconds).
 * Uses getYoutubeTranscript(videoId, "en") which you already import.
 * @param {number} playbackPosition - seconds
 * @returns {Promise<Array<{text:string, start:number, duration:number}>>}
 */
async function fetchTranscriptUpTo(playbackPosition) {
  try {
    await transcriptReady; // <-- Wait here until module has finished importing

    const videoId = getCurrentVideoId();
    if (!videoId) {
      console.warn("⚠️ fetchTranscriptUpTo: no video id available");
      return [];
    }

    // request full transcript via your helper
    const transcript = await getYoutubeTranscript(videoId, "en");

    if (!Array.isArray(transcript)) {
      console.warn(
        "⚠️ fetchTranscriptUpTo: transcript not an array",
        transcript
      );
      return [];
    }

    // filter up to current playback time (inclusive)
    const filtered = transcript.filter((entry) => {
      // normalize entry fields just in case
      const start =
        typeof entry.start === "number"
          ? entry.start
          : parseFloat(entry.start || 0);
      return start <= (playbackPosition || 0);
    });

    return filtered;
  } catch (err) {
    console.error("❌ fetchTranscriptUpTo error:", err);
    return [];
  }
}
/**
 * Robustly parse Gemini output that may be:
 * - raw JSON array string:    '[{...}]'
 * - wrapped in text/code fences
 * - double-encoded as a JSON string: "\"[\\n  {...}\\n]\""
 *
 * Returns parsed array or throws an Error.
 */
function robustParseGeminiOutput(raw) {
  if (!raw) throw new Error("Empty input");

  // 1) Try to find a bracketed JSON array first (most common)
  try {
    const bracketMatch = raw.match(/\[([\s\S]*)\]/);
    if (bracketMatch) {
      const candidate = bracketMatch[0]; // includes the outer [ ... ]
      return JSON.parse(candidate);
    }
  } catch (err) {
    // continue to other attempts
    console.warn("parse attempt 1 failed:", err);
  }

  // 2) If the whole raw is valid JSON (object/array/string) -> JSON.parse it
  try {
    const parsedOnce = JSON.parse(raw);
    // If parse returns string, it's likely double-encoded (a JSON string containing JSON)
    if (typeof parsedOnce === "string") {
      try {
        return JSON.parse(parsedOnce);
      } catch (err) {
        // parsedOnce might be the JSON array but with escaped chars, try cleaning
        const cleaned = parsedOnce.replace(/\\n/g, "\n").replace(/\\"/g, '"');
        return JSON.parse(cleaned);
      }
    }
    // If parsedOnce is array/object already, return it
    if (Array.isArray(parsedOnce) || typeof parsedOnce === "object")
      return parsedOnce;
  } catch (err) {
    console.warn("parse attempt 2 failed:", err);
  }

  // 3) Remove common wrappers (triple backticks or fences) then try again
  try {
    // remove ```json ... ``` or ``` ... ```
    let stripped = raw.replace(/```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
    // remove surrounding quotes if they exist
    stripped = stripped.trim();
    if (
      (stripped.startsWith('"') && stripped.endsWith('"')) ||
      (stripped.startsWith("'") && stripped.endsWith("'"))
    ) {
      stripped = stripped.slice(1, -1);
    }
    // unescape common escaped sequences
    stripped = stripped
      .replace(/\\n/g, "\n")
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'");
    return JSON.parse(stripped);
  } catch (err) {
    console.warn("parse attempt 3 failed:", err);
  }

  // 4) Last resort: try to unescape characters and extract array-like substring
  try {
    let s = raw;
    // convert common escape sequences
    s = s.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\'/g, "'");
    const m = s.match(/\[([\s\S]*)\]/);
    if (m) {
      return JSON.parse(m[0]);
    }
  } catch (err) {
    console.warn("parse attempt 4 failed:", err);
  }

  // Give up with a clear error
  throw new Error("Unable to parse Gemini output into JSON array");
}

async function handleAutoPause(intervalMinutes, playbackPosition) {
  try {
    const transcript = await fetchTranscriptUpTo(playbackPosition);

    const response = await fetch(`${BASE_URL}/api/gemini`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: transcript }),
    });

    const geminiOutput = await response.text();
    console.log("🧠 Gemini Output:", geminiOutput);

    const mcqs = parseGeminiOutput(geminiOutput);
    console.log("✅ Parsed MCQs:", mcqs);

    if (!Array.isArray(mcqs) || mcqs.length === 0) {
      console.warn("⚠️ No questions parsed from Gemini output");
      return;
    }

    renderQuestions(mcqs);
  } catch (error) {
    console.error("❌ AutoPause error:", error);
  }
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
