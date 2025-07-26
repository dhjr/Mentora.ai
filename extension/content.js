let lastSentVideoId = null;
let pauseInterval = 0.5 * 60 * 1000; // 2 minutes in milliseconds

function getVideoId() {
	const urlParams = new URLSearchParams(window.location.search);
	return urlParams.get("v");
}

function extractYoutubeApiKeyFromHtml(html) {
	const match = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
	return match ? match[1] : null;
}

async function extractYoutubeApiKey(videoId) {
	const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
	const response = await fetch(videoUrl);
	const html = await response.text();
	const apiKey = extractYoutubeApiKeyFromHtml(html);
	if (!apiKey) throw new Error("INNERTUBE_API_KEY not found");
	console.log("Sending to server:", { videoId, apiKey });
	return apiKey;
}

async function sendVideoIdToServer(videoId, apiKey) {
	const video = document.querySelector("video");
	const currentTime = video?.currentTime || 0;

	try {
		const res = await fetch(
			"https://sand-recet-hackathon.onrender.com/api/transcript",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					videoId,
					pauseTime: Date.now(),
					position: currentTime,
					apiKey, // ✅ Now correctly passed
				}),
			}
		);

		const data = await res.json();
		console.log("Transcript result:", data);
	} catch (err) {
		console.error("Failed to send video ID to server:", err);
	}
}

function showPauseNotification(minutes) {
	const notification = document.createElement("div");
	notification.textContent = `⏸️ Paused after ${minutes} minutes`;
	notification.style.position = "fixed";
	notification.style.bottom = "20px";
	notification.style.right = "20px";
	notification.style.background = "black";
	notification.style.color = "white";
	notification.style.padding = "10px 15px";
	notification.style.borderRadius = "8px";
	notification.style.zIndex = 9999;
	notification.style.boxShadow = "0 4px 8px rgba(0, 0, 0, 0.3)";
	document.body.appendChild(notification);
	setTimeout(() => notification.remove(), 3000);
}

function showFloatingPanel() {
	const panel = document.createElement("div");
	panel.textContent = "✨ Reflection Questions Coming...";
	panel.style.position = "fixed";
	panel.style.top = "80px";
	panel.style.right = "20px";
	panel.style.background = "#fffae6";
	panel.style.border = "1px solid #ccc";
	panel.style.padding = "12px 16px";
	panel.style.borderRadius = "12px";
	panel.style.fontWeight = "bold";
	panel.style.zIndex = 10000;
	panel.style.boxShadow = "0 2px 6px rgba(0,0,0,0.15)";
	document.body.appendChild(panel);
	setTimeout(() => panel.remove(), 5000);
}

async function monitorVideoChanges() {
	setInterval(async () => {
		const videoId = getVideoId();
		const video = document.querySelector("video");

		if (!videoId || !video) return;

		if (videoId !== lastSentVideoId) {
			try {
				const apiKey = await extractYoutubeApiKey(videoId);
				await sendVideoIdToServer(videoId, apiKey);
				lastSentVideoId = videoId;
			} catch (err) {
				console.error("Error during video ID send:", err);
			}
		}
	}, 5000);
}

function setupAutoPause() {
	const video = document.querySelector("video");
	if (!video) return;

	setInterval(() => {
		if (!video.paused) {
			video.pause();
			showPauseNotification(pauseInterval / 60000);
			showFloatingPanel();
		}
	}, pauseInterval);
}

// Initialize
window.addEventListener("yt-navigate-finish", () => {
	monitorVideoChanges();
	setupAutoPause();
});

if (document.readyState === "complete") {
	monitorVideoChanges();
	setupAutoPause();
} else {
	window.addEventListener("load", () => {
		monitorVideoChanges();
		setupAutoPause();
	});
}
