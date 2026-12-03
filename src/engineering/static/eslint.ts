import { readFile } from "node:fs/promises";
import path from "node:path";
import { ESLint, type Linter } from "eslint";
import tseslint from "typescript-eslint";
import { countCache, hashKey, readEntry, writeEntry } from "../../review/cache.js";
import type { FindingSeverity } from "./types.js";

export const BUILTIN_RULES: Linter.RulesRecord = {
  complexity: ["warn", 15],
  "max-depth": ["warn", 4],
  "max-lines-per-function": ["warn", { max: 80, skipBlankLines: true, skipComments: true }],
  "max-params": ["warn", 5],
  "no-empty": "warn",
  eqeqeq: ["warn", "smart"],
  "no-unused-vars": "off",
  "@typescript-eslint/no-unused-vars": "warn",
  "@typescript-eslint/no-explicit-any": "warn",
  "no-throw-literal": "warn",
};

// Parser only, no type information: works without the repo's tsconfig or node_modules.
const CONFIG: Linter.Config = {
  files: ["**/*.{ts,tsx,js,jsx,mjs,cjs}"],
  languageOptions: {
    parser: tseslint.parser as Linter.Parser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
  plugins: { "@typescript-eslint": tseslint.plugin as unknown as ESLint.Plugin },
  rules: BUILTIN_RULES,
};

export interface LintMessage {
  rule: string;
  severity: FindingSeverity;
  line: number;
  message: string;
}

export type LintFile = (repoRoot: string, file: string) => Promise<LintMessage[]>;

export const RULESET_VERSION = hashKey([ESLint.version, BUILTIN_RULES]);

// ESLint binds its working directory at creation, so there is one instance per repository.
const instances = new Map<string, ESLint>();
export function eslintFor(repoRoot: string): ESLint {
  let eslint = instances.get(repoRoot);
  if (!eslint) {
    eslint = new ESLint({
      cwd: repoRoot,
      overrideConfigFile: true,
      overrideConfig: [CONFIG],
      allowInlineConfig: false,
      ignore: false,
    });
    instances.set(repoRoot, eslint);
  }
  return eslint;
}

// Lints one file from its content on disk. The repo's config and inline directives are ignored.
export const lintFile: LintFile = async (repoRoot, file) => {
  const filePath = path.join(repoRoot, file);
  const results = await eslintFor(repoRoot).lintText(await readFile(filePath, "utf8"), { filePath });
  return results
    .flatMap((r) => r.messages)
    .filter((m) => m.fatal || m.ruleId)
    .map((m) => ({
      rule: m.fatal ? "parse-error" : m.ruleId!,
      severity: m.fatal ? "info" : m.severity === 2 ? "error" : "warning",
      line: m.line,
      message: m.message.replace(/\s+/g, " ").slice(0, 160),
    }));
};

export async function cachedLint(
  repoRoot: string,
  file: string,
  leafHash: string,
  lint: LintFile = lintFile,
): Promise<LintMessage[]> {
  const key = hashKey([file, leafHash, RULESET_VERSION]);
  const stored = await readEntry<LintMessage[]>(repoRoot, "lint", key);
  countCache("lint", stored !== null, file);
  if (stored) return stored;
  const messages = await lint(repoRoot, file);
  await writeEntry(repoRoot, "lint", key, messages);
  return messages;
}
