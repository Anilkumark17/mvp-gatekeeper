import { z } from "zod";

// Appended to the system prompt for JSON mode.
export const jsonInstruction = (schema: z.ZodTypeAny): string =>
  `\n\nRespond with one JSON object only, matching this JSON Schema:\n${JSON.stringify(z.toJSONSchema(schema))}`;
