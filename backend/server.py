from flask import Flask, request, jsonify
from youtube_transcript_api import YouTubeTranscriptApi

app = Flask(__name__)

def obtainTranscriptToFile(videoId, default="None"):
    if (videoId) == "None":
        print("no video id!")
        return {"error": "no video id!"}
    else:
        ytt_api = YouTubeTranscriptApi()
        transcript = ytt_api.fetch(videoId)

        with open("transcript.txt", "w", encoding="utf-8") as f:
            for i in transcript:
                f.write("text: " + "\"" + i.text + "\"" + "\n")
                f.write("start: "+ str(i.start) + "\n")
                f.write("duration: "+ str(i.duration) + "\n\n")

        print("Transcript saved to transcript.txt")
        return {"message": "Transcript saved successfully", "lines": len(transcript)}

@app.route("/get_transcript", methods=["GET"])
def get_transcript():
    video_id = request.args.get("video_id")
    result = obtainTranscriptToFile(video_id)
    return jsonify(result)

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
