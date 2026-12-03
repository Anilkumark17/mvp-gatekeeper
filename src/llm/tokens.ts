// A rough estimate only. The exact Qwen tokenizer is planned for the context-pack step.
export const estimateTokens = (text: string): number => Math.ceil(text.length / 3.5);
