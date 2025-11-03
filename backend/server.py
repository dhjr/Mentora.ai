from flask import Flask, request, jsonify
from youtube_transcript_api import YouTubeTranscriptApi, TranscriptsDisabled, NoTranscriptFound

app = Flask(__name__)

@app.route('/get_transcript', methods=['GET'])
def get_transcript():
    video_id = request.args.get('video_id')

    if not video_id:
        return jsonify({"error": "No video ID provided"}), 400

    try:
        transcript = YouTubeTranscriptApi.get_transcript(video_id)

        # Save to file
        with open("transcript.txt", "w", encoding="utf-8") as f:
            for entry in transcript:
                f.write(f"text: \"{entry['text']}\"\n")
                f.write(f"start: {entry['start']}\n")
                f.write(f"duration: {entry['duration']}\n\n")

        return jsonify({"message": "Transcript saved", "lines": len(transcript)})

    except TranscriptsDisabled:
        return jsonify({"error": "Transcript disabled"}), 404
    except NoTranscriptFound:
        return jsonify({"error": "No transcript found"}), 404
    except Exception as e:
        return jsonify({"error": str(e)}), 500

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
