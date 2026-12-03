// Used when the Qwen tokenizer is not loaded. 3.1 matches the upper end of the Step 9 calibration.
export const estimateTokens = (text: string): number => Math.ceil(text.length / 3.1);
