// // function filterTranscriptByTime(transcript, currentTime) {
// //   const lines = transcript.split("\n");
// //   return lines
// //     .filter((line) => {
// //       const match = line.match(/\[(\d+(\.\d+)?)\s*-\s*(\d+(\.\d+)?)\]/);
// //       if (!match) return true; // If no timestamp, keep it
// //       const endTime = parseFloat(match[3]);
// //       return endTime <= currentTime;
// //     })
// //     .join("\n");
// // }

// export async function sendTranscriptToSupabase(captions) {
//   try {
//     // captions is already a JS object array [{ text, start, length }, ...]
//     const pauseTime = Date.now(); // or any time marker you want

//     // 1. POST to Supabase Edge Function
//     const response = await fetch(
//       "https://naatvfcskvcglwteywdc.functions.supabase.co/extensions1",
//       {
//         method: "POST",
//         headers: {
//           "Content-Type": "application/json",
//           Authorization:
//             "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5hYXR2ZmNza3ZjZ2x3dGV5d2MiLCJyb2xlIjoiYW5vbiIsImlhdCI6MTc1MzQ3MzEyNywiZXhwIjoyMDY5MDQ5MTI3fQ.hYpywNLVSuLrdCKKh5eOa7uvZcz3orMcAttn9-YbCxg",
//         },
//         body: JSON.stringify({
//           transcript: captions,
//           pauseTime,
//         }),
//       }
//     );

//     if (!response.ok) {
//       console.error(
//         `❌ Supabase error: ${response.status} ${response.statusText}`
//       );
//       const errorText = await response.text();
//       console.error("Response:", errorText);
//       return;
//     }

//     // 2. Handle Supabase response
//     const text = await response.text();
//     try {
//       const cleaned = text.replace(/^```json\s*|\s*```$/g, "");
//       const result = JSON.parse(cleaned);
//       console.log("✅ Supabase Response:", result);
//     } catch (err) {
//       console.error("❌ Supabase returned non-JSON:", text);
//     }
//   } catch (error) {
//     console.error("❌ Error sending transcript to Supabase:", error);
//   }
// }

// // ✅ Run the function
// //sendTranscriptToSupabase();
