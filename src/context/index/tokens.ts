const stem = (token: string): string =>
  token.length > 3 && token.endsWith("s") && !token.endsWith("ss") ? token.slice(0, -1) : token;

export function tokenize(text: string): string[] {
  const parts = text
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .replace(/(\p{L})(\p{N})/gu, "$1 $2")
    .replace(/(\p{N})(\p{L})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .map((p) => p.toLowerCase())
    .filter((p) => p.length >= 2)
    .map(stem);
  return [...new Set(parts)];
}

// Stemmed like the tokens, so that "this" still matches after stemming.
const STOPWORDS = new Set(
  "the a an to of in on for and or with add update change make new use should must be is it this that from by"
    .split(" ")
    .map(stem),
);

export const termsFromText = (text: string): string[] => tokenize(text).filter((t) => !STOPWORDS.has(t));
