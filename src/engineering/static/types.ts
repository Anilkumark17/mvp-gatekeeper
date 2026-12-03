export type FindingSeverity = "error" | "warning" | "info";

export interface StaticFinding {
  rule: string; // "complexity", "max-lines-per-function", ...
  severity: FindingSeverity;
  file: string; // repo-relative
  line: number; // 1-based, a real line in the file
  message: string; // max 160 chars
  symbolId: string | null; // the pack item's symbol whose range contains the line
  source: "eslint-builtin";
}

export interface FileFact {
  file: string;
  lines: number;
  hasTest: boolean;
  testFiles: string[]; // max 3
  churn90d: number | null; // commits touching the file in 90 days; null when history is unavailable
  uncommitted: { added: number; removed: number } | null; // null when the file is clean
}

export interface ToolStatus {
  name: string;
  status: "ran" | "skipped" | "failed";
  reason: string;
  ms: number;
}

export interface StaticFacts {
  subtaskId: string;
  findings: StaticFinding[]; // max 25, sorted by severity, then file, then line
  files: FileFact[]; // one per distinct file in the pack, in pack order
  tools: ToolStatus[];
  text: string; // rendered block for the Analyser
  tokens: number;
}
