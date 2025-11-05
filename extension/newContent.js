async function isExtensionEnabled() {
  return new Promise((resolve) => {
    chrome.storage.local.get("extensionEnabled", (res) => {
      resolve(res.extensionEnabled ?? true);
    });
  });
}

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
  const quizModule = await import(chrome.runtime.getURL("quiz/quiz.js"));
  // Correctly access named exports:
  parseGeminiOutput = quizModule.parseGeminiOutput;
  renderQuestions = quizModule.renderQuestions;
})();

// ---- Variables and constants ----
let targetTime = null;
let timeWatcher = null;

let lastVideoId = null;

let currentVideo = null;
const BASE_URL = "http://localhost:3000";

(async () => {
  const extensionEnabled = await isExtensionEnabled();

  if (!extensionEnabled) {
    console.log(
      "🛑 Mentora.AI extension disabled — exiting content script early."
    );
    return; // stop further execution
  }

  // ---- rest of your logic goes here ----
  // for example: load transcript helper, define functions, start intervals, etc.
})();

// ---- Utility: get current video ID ----
function getCurrentVideoId() {
  const url = new URL(window.location.href);
  return url.searchParams.get("v");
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

function startTimeWatcher(intervalMinutes, baseTime) {
  stopTimeWatcher();

  if (!currentVideo) {
    currentVideo = document.querySelector("video");
    if (!currentVideo) {
      console.warn("⚠️ No video found to start watcher");
      return;
    }
  }

  clearInterval(timeWatcher);
  const intervalSeconds = intervalMinutes * 60;
  targetTime = baseTime + intervalSeconds;

  console.log(
    `⏱️ Watching video time... Will pause at ${targetTime.toFixed(2)} seconds`
  );

  timeWatcher = setInterval(() => {
    if (!currentVideo) return;
    const now = currentVideo.currentTime;

    if (now >= targetTime) {
      clearInterval(timeWatcher);
      console.log(`🎯 Target reached (${now.toFixed(2)}s). Pausing video...`);

      currentVideo.pause();
      handleAutoPause(intervalMinutes, now);
    }
  }, 1000);
}

function stopTimeWatcher() {
  clearInterval(timeWatcher);
  timeWatcher = null;
  targetTime = null;
  console.log("🛑 Time watcher stopped");
}

// Optional: clear watcher when video manually paused
function handleVideoPause() {
  console.log("⏸️ Video manually paused — watcher stopped");
  stopTimeWatcher();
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
function handleVideoPlay() {
  console.log("▶️ Video resumed");
  // optional: resume watcher if needed
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "TOGGLE_EXTENSION") {
    if (!msg.enabled) {
      console.log("🛑 Extension disabled — halting functions.");

      // stop timers, watchers, etc.
      clearInterval(yourWatcher);
      clearTimeout(pauseTimer);

      // Optional: pause video if running
      const v = document.querySelector("video");
      if (v && !v.paused) v.pause();
    } else {
      console.log("✅ Extension re-enabled.");
      // Reinitialize your logic if necessary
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
    console.log("📩 Received INTERVAL_CHANGED:", message);

    const { interval, baseTime } = message;

    if (typeof interval !== "number") {
      console.warn("⚠️ Invalid interval value");
      return;
    }

    if (typeof baseTime === "number") {
      // user clicked while video playing → start watcher from that time
      startTimeWatcher(interval, baseTime);
    } else {
      // fallback: get current time from video
      const v = document.querySelector("video");
      if (!v) return console.warn("⚠️ No video element found");
      startTimeWatcher(interval, v.currentTime);
    }
  }
  return true;
});
