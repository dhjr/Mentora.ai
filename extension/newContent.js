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
const quizReady = (async () => {
  try {
    const quizModule = await import(chrome.runtime.getURL("quiz/quiz.js"));
    parseGeminiOutput = quizModule.parseGeminiOutput;
    renderQuestions = quizModule.renderQuestions;
    console.log("✅ Quiz module loaded");
  } catch (err) {
    console.error("❌ Failed to load quiz module:", err);
  }
})();

// ---- Variables and constants ----
let targetTime = null;
let timeWatcher = null;

let lastVideoId = null;

let currentVideo = null;
const BASE_URL = "https://mentora-ai-szqb.onrender.com";
let currentIntervalMinutes = null;
let transcriptCache = null;
let lastQuizTime = 0;

let prefetchedMCQs = null;
let isPrefetching = false;
let activeQuizUpdater = null;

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
async function fetchTranscriptUpTo(playbackPosition, updateState = true) {
  try {
    // 1) Use cached transcript if available
    if (!transcriptCache) {
      await transcriptReady;
      const videoId = getCurrentVideoId();
      if (!videoId) {
        console.warn("⚠️ fetchTranscriptUpTo: no video id available");
        return [];
      }

      console.log("📥 Fetching full transcript for caching...");
      const transcript = await getYoutubeTranscript(videoId, "en");

      if (!Array.isArray(transcript)) {
        console.warn(
          "⚠️ fetchTranscriptUpTo: transcript not an array",
          transcript
        );
        return [];
      }
      transcriptCache = transcript;
    }

    // 2) Filter the segment between lastQuizTime and current playbackPosition
    console.log(
      `✂️ Filtering transcript segment from ${lastQuizTime.toFixed(
        2
      )}s to ${playbackPosition.toFixed(2)}s (UpdateState: ${updateState})`
    );

    const filtered = transcriptCache.filter((entry) => {
      // normalize entry fields just in case
      const start =
        typeof entry.start === "number"
          ? entry.start
          : parseFloat(entry.start || 0);

      // Include entries that start after the last quiz and before/at current position
      return start >= lastQuizTime && start <= (playbackPosition || 0);
    });

    // Update tracking for the next segment ONLY if requested
    if (updateState) {
      lastQuizTime = playbackPosition;
    }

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

/**
 * Central logic to send transcript data to Gemini, parse MCQ output, 
 * and automatically trigger the Quiz UI.
 */
async function fetchAndShowQuiz(transcriptData, isBackground = false) {
  if (!transcriptData || transcriptData.length === 0) {
    console.warn("⚠️ No transcript data to process");
    return null;
  }

  try {
    if (isBackground) isPrefetching = true;
    
    console.log(`📤 Sending transcript to Gemini (${isBackground ? 'Background' : 'Foreground'})...`);
    const response = await fetch(`${BASE_URL}/api/gemini`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: transcriptData }),
    });

    if (!response.ok) {
      const errorJson = await response.json().catch(() => ({}));
      throw new Error(`Gemini API error: ${response.status} - ${errorJson.error || 'Unknown error'}`);
    }

    const rawOutput = await response.text();
    const mcqs = robustParseGeminiOutput(rawOutput);

    if (!Array.isArray(mcqs) || mcqs.length === 0) {
      throw new Error("No valid MCQs parsed");
    }

    if (isBackground) {
      prefetchedMCQs = mcqs;
      isPrefetching = false;
      // If the UI is already waiting (loading state), update it now
      if (activeQuizUpdater) {
        activeQuizUpdater.update(mcqs);
        activeQuizUpdater = null;
      }
    } else {
      // Direct display
      const res = renderQuestions(mcqs, () => {
        if (currentVideo && currentVideo.paused) currentVideo.play();
      });
      return mcqs;
    }
  } catch (err) {
    console.error("❌ fetchAndShowQuiz error:", err);
    if (isBackground) isPrefetching = false;
    throw err;
  }
}

async function handleAutoPause(intervalMinutes, playbackPosition) {
  try {
    await quizReady; // Ensure UI functions are loaded

    // 1) Show the UI immediately (Loading State)
    console.log("🎨 Instant Pivot: Showing Loading Overlay");
    activeQuizUpdater = renderQuestions(null, () => {
      if (currentVideo && currentVideo.paused) currentVideo.play();
    }, { loading: true });

    // 2) If we already have background MCQs, swap them in
    if (prefetchedMCQs) {
      console.log("⚡ Using prefetched MCQs");
      activeQuizUpdater.update(prefetchedMCQs);
      prefetchedMCQs = null;
      activeQuizUpdater = null;
      lastQuizTime = playbackPosition; // Sync state after consuming prefetch
      return;
    }

    // 3) If a prefetch is currently in progress, just wait for it.
    if (isPrefetching) {
      console.log("⏳ Waiting for ongoing prefetch to complete...");
      // The fetchAndShowQuiz call started by prefetch will eventually call activeQuizUpdater.update
      // We just need to ensure lastQuizTime gets updated when it arrives.
      const originalUpdate = activeQuizUpdater.update;
      activeQuizUpdater.update = (data) => {
        lastQuizTime = playbackPosition;
        originalUpdate(data);
      };
      return;
    }

    // 4) Fetch now (UI stays in loading state)
    const transcript = await fetchTranscriptUpTo(playbackPosition, true);
    if (transcript.length === 0) {
      console.warn("⚠️ No transcript segment found at pause time.");
      document.getElementById("quiz-overlay")?.remove();
      if (currentVideo && currentVideo.paused) currentVideo.play();
      return;
    }

    await fetchAndShowQuiz(transcript, true); // this will trigger updater
  } catch (error) {
    console.error("❌ AutoPause flow error:", error);
    document.getElementById("quiz-overlay")?.remove();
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
  currentIntervalMinutes = intervalMinutes;

  const intervalSeconds = intervalMinutes * 60;
  targetTime = baseTime + intervalSeconds;

  console.log(
    `⏱️ Watching video time... Will pause at ${targetTime.toFixed(2)} seconds (Interval: ${intervalMinutes}m)`
  );

  timeWatcher = setInterval(() => {
    if (!currentVideo || currentVideo.paused) return; 
    const now = currentVideo.currentTime;

    // --- PROACTIVE PREFETCH ---
    // Trigger Gemini 15 seconds before the pause
    const prefetchTriggerTime = targetTime - 15;
    if (now >= prefetchTriggerTime && !prefetchedMCQs && !isPrefetching) {
      console.log("📡 Proactive Prefetch: Fetching next segment in background...");
      fetchTranscriptUpTo(targetTime, false).then(segment => {
         if (segment.length > 0) fetchAndShowQuiz(segment, true);
      });
    }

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

    // Reset cache and tracking for the new video
    transcriptCache = null;
    lastQuizTime = 0;
    prefetchedMCQs = null;
    isPrefetching = false;

    currentVideo = videoEl;
    if (currentVideo) {
       setupVideoListeners();
       // Prefetch the full transcript immediately
       fetchTranscriptUpTo(0).then(() => console.log("📦 Initial transcript cached"));
    }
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
  if (currentIntervalMinutes && currentVideo) {
    startTimeWatcher(currentIntervalMinutes, currentVideo.currentTime);
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "TOGGLE_EXTENSION") {
    if (!msg.enabled) {
      console.log("🛑 Extension disabled — halting functions.");

      // stop timers, watchers, etc.
      currentIntervalMinutes = null;
      stopTimeWatcher();

      // Optional: pause video if running
      const v = document.querySelector("video");
      if (v && !v.paused) v.pause();
    } else {
      console.log("✅ Extension re-enabled.");
      // If interval was previously saved in storage, we might want to reload it, 
      // but typically we wait for the next INTERVAL_CHANGED or handleVideoPlay 
      // with a fresh refresh.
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

      // Show loading UI immediately for manual request
      console.log("🎨 Manual Request: Showing Loading Overlay");
      activeQuizUpdater = renderQuestions(null, () => {
        if (currentVideo && currentVideo.paused) currentVideo.play();
      }, { loading: true });

      // Step 1: Get transcript (using optimization)
      console.log("🧠 Fetching optimized transcript...");
      await quizReady;
      const video = document.querySelector("video");
      const playbackPosition = video ? video.currentTime : 0;
      
      const transcript = await fetchTranscriptUpTo(playbackPosition, true);
      
      if (transcript.length === 0) {
        document.getElementById("quiz-overlay")?.remove();
        throw new Error("No new content watched since last quiz to generate questions.");
      }

      // Step 2 & 3: Send to Gemini and update UI
      // We use isBackground=true here so it hits the 'activeQuizUpdater' flow
      const mcqs = await fetchAndShowQuiz(transcript, true);

      sendResponse({ success: true, result: mcqs });
    } catch (err) {
      console.error("❌ Error in FETCH_TRANSCRIPT flow:", err);
      // Ensure UI is removed on error
      document.getElementById("quiz-overlay")?.remove();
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
