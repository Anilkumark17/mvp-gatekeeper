// A real limit restricts how work is done or what must not change.
// A quote with none of these markers is treated as a work step, not a limit.
export const CONSTRAINT_MARKERS =
  /\b(?:do\s+not|don['’]t|never|avoid|must|only|without|keep|no\s+more\s+than|at\s+most|under|below|within|less\s+than|preserve|backwards?[\s-]+compatible|unchanged)\b|\d\s*(?:(?:ms|s|mb|kb|rps)\b|%)/i;
