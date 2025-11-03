import "dotenv/config"; // loads .env automatically
import { GoogleGenerativeAI } from "@google/generative-ai";

// load the API key from the environment
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

async function main() {
  try {
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
    const result = await model.generateContent(
      "Explain how AI works in a few words"
    );
    console.log("✅ Gemini says:", result.response.text());
  } catch (err) {
    console.error("❌ Error:", err);
  }
}

main();
