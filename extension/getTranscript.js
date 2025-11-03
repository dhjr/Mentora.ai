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

  try {
    console.log("✅ Transcript obtained:");
    console.table(transcript); // neat console output
  } catch {
    console.error("❌ Error fetching transcript:", err);
  }

  return transcript;
}
