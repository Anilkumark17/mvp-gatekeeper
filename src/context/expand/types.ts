export interface TermGroup {
  base: string; // a token the developer used, e.g. "login"
  variants: string[]; // tokens of synonyms used in code, e.g. "signin", "auth"
}

export interface Expansion {
  bySubtask: Record<string, TermGroup[]>; // keyed by subtask id
  failed: boolean; // true if the model call failed and only base terms are used
  degraded: boolean; // a model call was expected but failed
  degradedReason: string; // "" unless degraded
}
