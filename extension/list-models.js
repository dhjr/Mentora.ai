import "dotenv/config";
import { GoogleGenerativeAI } from "@google/generative-ai";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

async function listModels() {
  try {
    console.log("🔍 Fetching available models for your API key...");
    const result = await genAI.listModels();
    
    console.log("\n✅ Available Models:");
    console.log("-------------------");
    
    // Sort by name for readability
    const sortedModels = result.models.sort((a, b) => a.name.localeCompare(b.name));
    
    sortedModels.forEach((m) => {
      if (m.supportedGenerationMethods.includes("generateContent")) {
        console.log(`- ${m.name.replace('models/', '')}`);
        console.log(`  Description: ${m.description}`);
        console.log(`  Limits: ${m.inputTokenLimit} input / ${m.outputTokenLimit} output tokens\n`);
      }
    });

    console.log("-------------------");
    console.log("💡 Tip: Look for 'gemini-1.5-flash' or 'gemini-1.5-flash-latest' for higher quotas.");
  } catch (err) {
    console.error("\n❌ Error listing models:", err.message);
    if (err.message.includes("API key not valid")) {
      console.log("⚠️  Please check if your GEMINI_API_KEY is correct in the .env file.");
    }
  }
}

listModels();
