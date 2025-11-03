document.addEventListener("DOMContentLoaded", () => {
  const executeBtn = document.getElementById("execute");
  if (!executeBtn) return;
  executeBtn.addEventListener("click", async () => {
    console.log("▶️ Execute clicked");

    // Send a message to the content script running on the current tab
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    chrome.tabs.sendMessage(tab.id, { type: "FETCH_TRANSCRIPT" });
  });

  // Interval part (unchanged)
  chrome.storage.local.get(["pauseInterval"], (res) => {
    document.getElementById("intervalInput").value = res.pauseInterval || 0.02;
  });

  document.getElementById("saveIntervalBtn").addEventListener("click", () => {
    const interval = parseFloat(document.getElementById("intervalInput").value);

    if (isNaN(interval) || interval < 0.02) {
      alert("Please enter a valid number (minimum 0.02 minute)");
      return;
    }

    chrome.storage.local.set({ pauseInterval: interval }, () => {
      alert(`✅ Auto-pause interval set to ${interval} minutes`);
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

// --- Function injected into YouTube page ---
async function getYoutubeTranscriptAndLog(videoId) {
  async function getYoutubeTranscript(videoId, language = "en") {
    const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const html = await fetch(videoUrl).then((res) => res.text());

    const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
    if (!apiKeyMatch) throw new Error("INNERTUBE_API_KEY not found.");
    const apiKey = apiKeyMatch[1];

    const playerData = await fetch(
      `https://www.youtube.com/youtubei/v1/player?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          context: {
            client: { clientName: "ANDROID", clientVersion: "20.10.38" },
          },
          videoId,
        }),
      }
    ).then((res) => res.json());

    const tracks =
      playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!tracks) throw new Error("No captions found.");
    const track = tracks.find((t) => t.languageCode === language);
    if (!track) throw new Error(`No captions for language: ${language}`);

    const baseUrl = track.baseUrl.replace(/&fmt=\w+$/, "");
    const xmlText = await fetch(baseUrl).then((res) => res.text());
    const parser = new DOMParser();
    const xml = parser.parseFromString(xmlText, "text/xml");

    const texts = Array.from(xml.getElementsByTagName("text"));
    return texts.map((node) => ({
      text: decodeURIComponent(node.textContent || "")
        .replace(/\+/g, " ")
        .trim(),
      start: parseFloat(node.getAttribute("start")),
    }));
  }

  try {
    const transcript = await getYoutubeTranscript(videoId, "en");
    console.log("✅ Transcript JSON:", transcript);
    console.log("🟢 Captions count:", transcript.length);
  } catch (err) {
    console.error("❌ Error fetching transcript:", err);
  }
}
