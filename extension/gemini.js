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
      "Here is the youtube transcript data for a video.As an expert in the topic, generate 5 MCQ questions.Output answer in json in the following way: {id: <questionNumber>,question,options:list of options with numbers[],correctAnswer:optionNumber} DO NOT OUTPUT ANYTHING ELSE.";

    // Allow overriding via function argument
    const effectivePrompt = systemPrompt || basePrompt;

    // Format input
    const promptData = JSON.stringify(jsonData, null, 2);
    console.log(`📊 Gemini Request Stats: ${jsonData.length} entries, ${promptData.length} chars`);

    const input = `
${effectivePrompt}

Transcript JSON:
\`\`\`json
${promptData}
\`\`\`
`;

    // Generate response
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });
    const result = await model.generateContent(input);
    const output = result.response.text();

    console.log("✅ Gemini Output:\n", output);
    let parsed;
    try {
      const m = output.match(/\[([\s\S]*)\]/);
      parsed = m ? JSON.parse(m[0]) : JSON.parse(output);
      // return JSON object to client
      return parsed; // or res.json(parsed) if in Express
    } catch (e) {
      // fallback: return raw text but client will need robust parsing
      return output;
    }
  } catch (error) {
    console.error("❌ Gemini Processing Error (Details):", {
      message: error.message,
      stack: error.stack,
      requestData: jsonData ? "Present" : "Missing"
    });
    throw error;
  }
}
