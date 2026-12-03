import { config } from "../config.js";
import { todayUsage } from "../llm/usage.js";
import { formatUsage } from "./shared.js";

console.log(formatUsage(await todayUsage(), config.GROQ_TPD_LIMIT));
