import express from "express";
import cors from "cors";
import getYoutubeTranscript from "./getTranscript.js";
import fs from "fs/promises";
import "dotenv/config";
import { processWithGemini } from "./gemini.js";
const app = express();
console.log(
  "🔑 Gemini Key Loaded:",
  process.env.GEMINI_API_KEY ? "✅ Yes" : "❌ Missing"
);

app.use(
  cors({
    origin: ["https://www.youtube.com", "chrome-extension://*"],
    methods: ["GET", "POST"],
    allowedHeaders: ["Content-Type"],
  })
);

app.use(express.json());

// ------------------
// 📍 1. Pause Event Logger
// ------------------
async function logPauseEvent({ videoId, interval, pauseTime }) {
  const formattedPauseTime = (Math.round(pauseTime * 100) / 100).toFixed(2);
  const logEntry = {
    videoId,
    interval,
    pauseTime: formattedPauseTime,
    type: "AUTO_PAUSE",
  };

  try {
    console.log("🕒 Pause event logged:", logEntry);

    // Fetch transcript for this video
    console.log("🧠 Fetching transcript for video:", videoId);
    const transcript = await getYoutubeTranscript(videoId, "en");

    return logEntry;
  } catch (error) {
    console.error("❌ Error during pause event handling:", error);
    throw error;
  }
}

app.post("/api/pause-event", async (req, res) => {
  const { videoId, interval, pauseTime } = req.body;

  if (!videoId || interval === undefined || pauseTime === undefined) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  try {
    const logEntry = await logPauseEvent({ videoId, interval, pauseTime });
    res.json({ message: "Pause event recorded", data: logEntry });
  } catch (error) {
    res.status(500).json({ error: "Failed to record pause event" });
  }
});

// ------------------
// 📍 2. Questions API
// ------------------
app.get("/api/questions", async (req, res) => {
  try {
    const data = await fs.readFile("result.json", "utf-8");
    res.json(JSON.parse(data));
  } catch (err) {
    console.error("❌ Error reading result.json:", err);
    res.status(500).json({ error: "Could not read questions file." });
  }
});

app.post("/api/gemini", async (req, res) => {
  try {
    const { systemPrompt, data } = req.body;
    const aiResponse = await processWithGemini(systemPrompt, data);
    res.json({ success: true, response: aiResponse });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ------------------
// 📍 3. Start Server
// ------------------
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server running locally on http://localhost:${PORT}`);
});
