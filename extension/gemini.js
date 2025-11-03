import "dotenv/config";
import { GoogleGenerativeAI } from "@google/generative-ai";

// Initialize Gemini client once
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

/**
 * Processes YouTube transcript JSON and generates 5 MCQs using Gemini.
 * @param {string} systemPrompt - (Optional) Extra instruction or override.
 * @param {Array<Object>} jsonData - Transcript data [{ text, start, duration }]
 * @returns {Promise<string>} - Gemini output (JSON string of MCQs).
 */
export async function processWithGemini(systemPrompt, jsonData) {
  try {
    // Default system prompt (if not provided externally)
    const basePrompt =
      "Here is the YouTube transcript data for a video, up until the time the user has paused the video. " +
      "As an expert in this topic, generate 5 MCQ questions. " +
      "Only provide question id, question, and answer in valid JSON format. " +
      "DO NOT OUTPUT ANYTHING ELSE.";

    // Allow overriding via function argument
    const effectivePrompt = systemPrompt || basePrompt;

    // Format input
    const input = `
${effectivePrompt}

Transcript JSON:
\`\`\`json
${JSON.stringify(jsonData, null, 2)}
\`\`\`
`;

    // Generate response
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
    const result = await model.generateContent(input);
    const output = result.response.text();

    console.log("✅ Gemini Output:\n", output);
    return output;
  } catch (error) {
    console.error("❌ Gemini Processing Error:", error);
    throw error;
  }
}
