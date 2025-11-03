export default async function getYoutubeTranscript(videoId, language = "en") {
  const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const html = await fetch(videoUrl).then((res) => res.text());

  // Extract the internal API key
  const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
  if (!apiKeyMatch) throw new Error("INNERTUBE_API_KEY not found.");
  const apiKey = apiKeyMatch[1];

  // Fetch player data
  const playerData = await fetch(
    `https://www.youtube.com/youtubei/v1/player?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "ANDROID",
            clientVersion: "20.10.38",
          },
        },
        videoId,
      }),
    }
  ).then((res) => res.json());

  // Extract caption tracks
  const tracks =
    playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!tracks) throw new Error("No captions found.");

  const track = tracks.find((t) => t.languageCode === language);
  if (!track) throw new Error(`No captions for language: ${language}`);

  const baseUrl = track.baseUrl.replace(/&fmt=\w+$/, "");

  // Fetch the caption XML
  const xmlText = await fetch(baseUrl).then((res) => res.text());
  const parser = new DOMParser();
  const xml = parser.parseFromString(xmlText, "text/xml");

  const texts = Array.from(xml.getElementsByTagName("text"));

  // Convert XML <text> nodes to JSON
  const transcript = texts.map((node, index) => {
    const start = parseFloat(node.getAttribute("start"));
    const nextNode = texts[index + 1];
    const end = nextNode
      ? parseFloat(nextNode.getAttribute("start"))
      : start + 2; // fallback duration 2s

    const duration = +(end - start).toFixed(2);
    const text = decodeURIComponent(node.textContent || "")
      .replace(/\+/g, " ")
      .trim();

    return { text, start, duration };
  });

  return transcript;
}

// Test run
(async () => {
  try {
    const videoId = "oRdxUFDoQe0"; // Replace dynamically if needed
    const transcript = await getYoutubeTranscript(videoId, "en");

    console.log("✅ Transcript obtained:");
    transcript.forEach((item, i) => {
      console.log(`#${i + 1}`, item);
    });

    // Save as file
    const blob = new Blob([JSON.stringify(transcript, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "transcript.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error("❌ Error fetching transcript:", err);
  }
})();


