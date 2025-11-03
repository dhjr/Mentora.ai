import express from "express";
import cors from "cors";
import getYoutubeTranscript from "./getTranscript.js";
import fs from "fs/promises";
import path from "path";
import { sendTranscriptToSupabase } from "./sendToSupabase.js";

const app = express();

// ✅ Allow requests from YouTube and your local extension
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

    // Optional: Save to a local file (uncomment if you want logs)
    // await fs.appendFile("pause-events.log", JSON.stringify(logEntry) + ",\n");

    console.log("📤 Sending transcript to Supabase...");
    await sendTranscriptToSupabase(pauseTime); // ❗ You probably want to send the transcript, not pauseTime
    console.log("✅ Transcript sent to Supabase");

    return logEntry;
  } catch (error) {
    console.error("❌ Error logging or sending to Supabase:", error);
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
// Option A — Static JSON file
app.get("/api/questions", async (req, res) => {
  try {
    const data = await fs.readFile("result.json", "utf-8");
    res.json(JSON.parse(data));
  } catch (err) {
    console.error("❌ Error reading result.json:", err);
    res.status(500).json({ error: "Could not read questions file." });
  }
});

// Option B — Dynamic questions per video (if you implement per-video files)
/*
app.get("/api/questions", async (req, res) => {
  const videoId = req.query.videoId;
  if (!videoId) return res.status(400).json({ error: "Missing videoId" });

  const filePath = path.join("results", `${videoId}.json`);
  try {
    const data = await fs.readFile(filePath, "utf-8");
    res.json(JSON.parse(data));
  } catch (err) {
    console.error("❌ Error reading file:", err);
    res.status(404).json({ error: "No results found for this video." });
  }
});
*/

// ------------------
// 📍 3. Start Server
// ------------------
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server running locally on http://localhost:${PORT}`);
});
