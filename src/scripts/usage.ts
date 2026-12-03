import { config } from "../config.js";
import { setUsedToday, todayUsage } from "../llm/usage.js";
import { formatUsage } from "./shared.js";

const args = process.argv.slice(2);
const at = args.indexOf("--set-used");
if (at >= 0) {
  const used = Number(args[at + 1]);
  if (!args[at + 1] || !Number.isInteger(used) || used < 0) {
    console.error("usage: npm run usage -- --set-used <non-negative integer>");
    process.exit(1);
  }
  await setUsedToday(used);
}
console.log(formatUsage(await todayUsage(), config.GROQ_TPD_LIMIT));
