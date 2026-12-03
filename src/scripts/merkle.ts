import path from "node:path";
import { detectChanges } from "../context/merkle/index.js";

const LIMIT = 20;

const report = await detectChanges(path.resolve(process.argv[2] ?? process.cwd()));
const short = (list: string[]) =>
  list.length > LIMIT ? { first: list.slice(0, LIMIT), total: list.length } : list;

console.log(
  JSON.stringify(
    { ...report, added: short(report.added), modified: short(report.modified), deleted: short(report.deleted) },
    null,
    2,
  ),
);
