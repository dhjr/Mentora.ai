
def obtainTranscriptToFile(videoId, default="None"):
    
    if(videoId) == "None":
        print("no video id!")
    else:

        from youtube_transcript_api import YouTubeTranscriptApi
        ytt_api = YouTubeTranscriptApi()
        
        transcript = ytt_api.fetch(videoId)


        with open("transcript.txt", "w", encoding="utf-8") as f:

            for i in transcript:
                f.write("text: " + "\"" + i.text + "\"" + "\n")
                f.write("start: "+ str(i.start) +"\n")
                f.write('duration: '+ str(i.duration) +'\n')
                f.write("\n")



        print("Transcript saved to transcript.txt")

        f.close()