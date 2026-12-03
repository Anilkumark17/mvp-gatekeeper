export type PackRole = "start" | "callee" | "caller" | "related" | "external";
export type PackForm = "full" | "trimmed" | "signature" | "window" | "line";

export interface PackItem {
  role: PackRole;
  symbolId: string | null; // null for externals
  file: string;
  startLine: number;
  endLine: number;
  form: PackForm;
  tokens: number;
  changed: boolean; // the file is in the Merkle added or modified list
  merged?: string[]; // other symbol ids rendered in this block
}

export interface ContextPack {
  subtaskId: string;
  text: string; // the full pack text sent to the Analyser
  tokens: number;
  budget: number;
  tokenizer: "qwen" | "estimate";
  items: PackItem[];
  omitted: { symbolId: string | null; role: PackRole; reason: string }[];
  degraded: boolean;
  degradedReasons: string[];
}
