import { readFileSync, existsSync, realpathSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { resolveInWorkspace, type Workspaces } from "./workspace.js";

export const slash = (p: string): string => p.replace(/\\/g, "/");

export interface Project {
  root: string; // real path of the repository, forward slashes
  service: ts.LanguageService;
  addRoots(files: string[]): void; // absolute paths
  abs(file: string): string; // repo-relative to absolute
  relative(file: string): string | null; // null if outside the repository
  setDeadline(at: number): void;
  paths: ts.MapLike<string[]> | undefined; // tsconfig path aliases
  workspaceResolutions(): number;
}

function findTsconfig(root: string, startFile: string): string | null {
  let dir = path.dirname(path.join(root, startFile));
  for (;;) {
    const candidate = path.join(dir, "tsconfig.json");
    if (existsSync(candidate)) return candidate;
    if (path.relative(root, dir) === "") return null;
    dir = path.dirname(dir);
  }
}

function compilerOptions(tsconfig: string | null): ts.CompilerOptions {
  let options: ts.CompilerOptions = {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    checkJs: false,
  };
  if (tsconfig) {
    const read = ts.readConfigFile(tsconfig, ts.sys.readFile);
    // Only the options are used, so skip the directory scan for fileNames.
    const host: ts.ParseConfigHost = { ...ts.sys, readDirectory: () => [] };
    options = ts.parseJsonConfigFileContent(read.config ?? {}, host, path.dirname(tsconfig), undefined, tsconfig).options;
  }
  return { ...options, allowJs: true, noEmit: true, skipLibCheck: true };
}

interface Entry {
  project: Project;
  setVersions(versionOf: (file: string) => string | undefined): void;
}

const services = new Map<string, Entry>();

function create(root: string, tsconfig: string | null, startFile: string, workspaces: Workspaces): Entry {
  const viaWorkspace = new Set<string>();
  // Without these, a monorepo repeats the same failed lookups thousands of times.
  const fromWorkspace = new Map<string, ts.ResolvedModuleFull | null>();
  let resolutions: ts.ModuleResolutionCache | undefined;
  const options = compilerOptions(tsconfig);
  const roots = new Set<string>();
  const snapshots = new Map<string, { version: string; snapshot: ts.IScriptSnapshot }>();
  let versionOf: (file: string) => string | undefined = () => undefined;
  let projectVersion = 0;
  let deadline = Infinity;

  const abs = (file: string): string => `${root}/${file}`;
  const relative = (file: string): string | null => {
    const full = slash(file);
    return full.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? full.slice(root.length + 1) : null;
  };
  const version = (file: string): string => {
    const rel = relative(file);
    return (rel === null ? undefined : versionOf(rel)) ?? "0";
  };

  const host: ts.LanguageServiceHost = {
    getScriptFileNames: () => [...roots],
    getScriptVersion: version,
    getScriptSnapshot: (file) => {
      const current = version(file);
      const cached = snapshots.get(file);
      if (cached?.version === current) return cached.snapshot;
      let text: string;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        return undefined;
      }
      const snapshot = ts.ScriptSnapshot.fromString(text);
      snapshots.set(file, { version: current, snapshot });
      return snapshot;
    },
    getProjectVersion: () => String(projectVersion),
    getCurrentDirectory: () => (tsconfig ? slash(path.dirname(tsconfig)) : root),
    getCompilationSettings: () => options,
    getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
    getCancellationToken: () => ({ isCancellationRequested: () => Date.now() >= deadline }),
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
    realpath: ts.sys.realpath,
    resolveModuleNameLiterals: (literals, containingFile, redirected, settings, sourceFile) =>
      literals.map((literal) => {
        const mode = ts.getModeForUsageLocation(sourceFile, literal, settings);
        const standard = ts.resolveModuleName(literal.text, containingFile, settings, ts.sys, resolutions, redirected, mode);
        if (standard.resolvedModule) return standard;
        let resolvedModule = fromWorkspace.get(literal.text);
        if (resolvedModule === undefined) {
          resolvedModule = resolveInWorkspace(root, workspaces, literal.text);
          fromWorkspace.set(literal.text, resolvedModule);
        }
        if (!resolvedModule) return standard;
        viaWorkspace.add(`${containingFile}|${literal.text}`);
        return { resolvedModule };
      }),
  };

  const addRoots = (files: string[]): void => {
    for (const file of files) {
      if (!roots.has(file)) {
        roots.add(file);
        projectVersion++;
      }
    }
  };
  addRoots([abs(startFile)]);

  return {
    project: {
      root,
      service: ts.createLanguageService(host),
      addRoots,
      abs,
      relative,
      setDeadline: (at) => {
        deadline = at;
      },
      paths: options.paths,
      workspaceResolutions: () => viaWorkspace.size,
    },
    setVersions: (next) => {
      versionOf = next;
      // Files may have appeared or gone since the last call.
      fromWorkspace.clear();
      resolutions = ts.createModuleResolutionCache(root, (f) => f, options);
      projectVersion++;
    },
  };
}

// One service per tsconfig for the life of the process.
export function getProject(
  repoRoot: string,
  startFile: string,
  versionOf: (file: string) => string | undefined,
  workspaces: Workspaces,
): Project {
  const root = slash(realpathSync.native(repoRoot));
  const tsconfig = findTsconfig(root, startFile);
  const key = tsconfig ?? `${root}#default`;
  let entry = services.get(key);
  if (!entry) services.set(key, (entry = create(root, tsconfig, startFile, workspaces)));
  entry.setVersions(versionOf);
  entry.project.addRoots([entry.project.abs(startFile)]);
  return entry.project;
}
