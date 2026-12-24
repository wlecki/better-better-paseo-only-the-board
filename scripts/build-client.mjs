#!/usr/bin/env node
// Install-time client build: a smaller catalog for every reconnect.
//
//   node scripts/build-client.mjs             sizes only, writes nothing
//   node scripts/build-client.mjs --out <dir> writes index.client.ts and tasks-chunk.ts into <dir>
//   node scripts/build-client.mjs --install   the manifest's build step (paseo-plugin.json)
//
// Paseo compiles `index.client.ts(x)` with esbuild, without minifying, and
// sends the result to the app inside the plugin catalog, again on every
// reconnect. Paseo's own entry lookup takes `index.client.ts` before
// `index.client.tsx`, and its manifest `build` runs before that lookup, on
// installs and updates only (never for a directory source, so a checkout
// keeps compiling from source). This script makes two things there:
//
// 1. `index.client.ts`: the bundle, built with the host's options plus
//    `minify`, carried as a string the file evaluates with `new Function`.
//    As code the host would print it back out (about a third larger); as a
//    string it travels as is.
// 2. `server/tasks-chunk.ts`: the Tasks board's code (`client/tasks/chunk/
//    entry.ts`) and the board settings page, left out of the bundle; the
//    plugin server sends it when the board, its sidebar entry or the
//    settings page first show (`tasksChunkRpc`), and the client keeps it
//    across reconnects (`chunk/remote.ts`).
//
// The chunk must not hold copies of modules the bundle holds (one enabled
// store, one board session, one language), so every module both would
// contain stays in the bundle and reaches the chunk through
// `bc-tasks-shared`, a registry of those modules' exports. The registry
// holds only the names the chunk imports (`sharedNames`), as getters, so a
// shared module's other exports can still be tree-shaken out of the bundle;
// a chunk that takes a whole namespace (`import * as`, `export *`) gets it
// all. Sharing a name keeps its code in the bundle, which can pull in more,
// so the two builds repeat until the shared names hold still.
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Paseo's client externals (`packages/server/src/server/plugins/compiler.ts`). */
export const HOST_EXTERNALS = [
  "@getpaseo/plugin",
  "@getpaseo/plugin/client",
  "@getpaseo/plugin/client/ui",
  "@getpaseo/plugin/client/react-native",
  "@tanstack/react-query",
  "react",
  "react/jsx-runtime",
  "react-native",
  "zod",
];

const SHARED_PREFIX = "bc-shared:";
const CHUNK_ENTRY = "client/tasks/chunk/entry.ts";
const CHUNK_DIR = "client/tasks/chunk";

/** The host's client options (compiler.ts), minified. */
function hostOptions(root) {
  return {
    bundle: true,
    format: "cjs",
    jsx: "automatic",
    platform: "neutral",
    target: "es2020",
    mainFields: ["module", "main"],
    supported: { "async-await": false },
    external: HOST_EXTERNALS,
    treeShaking: true,
    minify: true,
    write: false,
    metafile: true,
    logLevel: "silent",
    absWorkingDir: root,
  };
}

/**
 * The host's post-pass (`makeHermesInteropEager`), which it cannot apply
 * inside a string, and in its minified spelling. esbuild's `__copyProps`
 * makes one getter per export in a `for (let ... of ...)` loop, and Hermes
 * gives every closure made in such a loop the last value, so each named
 * import would read the last export. The host swaps the getter for a value
 * (`get: () => from[key]`); minified it reads `get:()=>t[r]`. The helper
 * appears once per output, so anything else means esbuild changed it.
 */
const COPY_PROPS_GETTER = /\{get:\(\)=>([\w$]+)\[([\w$]+)\],enumerable:/g;

function hermesInterop(code, name) {
  const found = code.match(COPY_PROPS_GETTER) ?? [];
  if (found.length !== 1) throw new Error(`build-client: expected one esbuild __copyProps getter in the ${name}, found ${found.length}`);
  return code.replace(COPY_PROPS_GETTER, "{value:$1[$2],enumerable:");
}

function loadEsbuild(root) {
  return createRequire(path.join(root, "package.json"))("esbuild");
}

/** Files the output holds code from, relative to the root. */
function liveInputs(metafile) {
  const output = Object.values(metafile.outputs)[0];
  return new Set(Object.entries(output.inputs).filter(([, input]) => input.bytesInOutput > 0).map(([file]) => file));
}

async function buildMain(esbuild, root, shared, chunkId) {
  const remote = path.join(root, CHUNK_DIR, "remote.ts");
  const result = await esbuild.build({
    ...hostOptions(root),
    entryPoints: [path.join(root, "index.client.tsx")],
    define: {
      __BC_TASKS_CHUNK_ID__: JSON.stringify(chunkId),
      // Bench builds send their load timing marks on their own (`client/debug/load-trace.ts`).
      __BC_LOAD_TRACE__: process.env.BC_LOAD_TRACE === "1" ? "true" : "false",
    },
    plugins: [
      {
        name: "bc-tasks-remote",
        setup(build) {
          // The bundle takes the chunk from the server, not from source.
          build.onResolve({ filter: /^\.\/source$/ }, (args) =>
            path.resolve(args.resolveDir) === path.join(root, CHUNK_DIR) ? { path: remote } : undefined,
          );
          build.onResolve({ filter: /^bc-tasks-shared$/ }, () => ({ path: "bc-tasks-shared", namespace: "bc-tasks-shared" }));
          build.onLoad({ filter: /.*/, namespace: "bc-tasks-shared" }, () => ({
            contents: sharedRegistry(root, shared),
            loader: "ts",
            resolveDir: root,
          }));
        },
      },
    ],
  });
  return { code: hermesInterop(result.outputFiles[0].text, "bundle"), inputs: liveInputs(result.metafile) };
}

/**
 * The registry module: for each shared file, the names the chunk imports, as
 * getters (live, like the import bindings they read), or the whole namespace
 * (`"*"`).
 */
function sharedRegistry(root, shared) {
  const files = [...shared.keys()].sort();
  const imports = [];
  const entries = [];
  files.forEach((file, index) => {
    const from = JSON.stringify(path.join(root, file));
    const key = JSON.stringify(SHARED_PREFIX + file);
    const names = shared.get(file);
    if (names === "*") {
      imports.push(`import * as m${index} from ${from};`);
      entries.push(`  ${key}: m${index},`);
      return;
    }
    const sorted = [...names].sort();
    if (sorted.length === 0) {
      imports.push(`import ${from};`);
      entries.push(`  ${key}: {},`);
      return;
    }
    const locals = sorted.map((_, at) => `m${index}_${at}`);
    imports.push(`import { ${sorted.map((name, at) => `${JSON.stringify(name)} as ${locals[at]}`).join(", ")} } from ${from};`);
    const getters = sorted.map((name, at) => `get ${JSON.stringify(name)}() { return ${locals[at]}; }`);
    entries.push(`  ${key}: { ${getters.join(", ")} },`);
  });
  return `${imports.join("\n")}\nexport default {\n${entries.join("\n")}\n};\n`;
}

const SHARED_SPECIFIER = /(?:^|[;\n])\s*(import|export)\s*([^;]*?)\s*from\s*"(bc-shared:[^"]+)"/g;
const SHARED_BARE_IMPORT = /(?:^|[;\n])\s*import\s*"(bc-shared:[^"]+)"/g;

/**
 * The names an unminified ESM build of the chunk imports from each shared
 * module: `{ a, b as c }` gives `a` and `b`, a default import `default`, and
 * `* as` or `export *` the whole namespace (`"*"`).
 */
export function sharedNames(code) {
  const found = new Map();
  const add = (file, names) => {
    const known = found.get(file);
    if (known === "*" || names === "*") {
      found.set(file, "*");
      return;
    }
    found.set(file, new Set([...(known ?? []), ...names]));
  };
  for (const [, keyword, clause, specifier] of code.matchAll(SHARED_SPECIFIER)) {
    const file = specifier.slice(SHARED_PREFIX.length);
    if (clause.includes("*")) {
      add(file, "*");
      continue;
    }
    const names = [];
    const braces = /\{([^}]*)\}/.exec(clause);
    if (braces) {
      for (const part of braces[1].split(",")) {
        const name = part.trim().split(/\s+as\s+/)[0].trim();
        if (name) names.push(name.replace(/^"|"$/g, ""));
      }
    }
    // `import x from`, `import x, { ... } from`: a default import.
    if (keyword === "import" && /^[\w$]+\s*(,|$)/.test(clause.trim())) names.push("default");
    add(file, names);
  }
  for (const [, specifier] of code.matchAll(SHARED_BARE_IMPORT)) add(specifier.slice(SHARED_PREFIX.length), []);
  return found;
}

async function buildChunk(esbuild, root, mainInputs) {
  const shareFrom = (build) => {
    build.onResolve({ filter: /^\./ }, async (args) => {
      if (args.pluginData?.bcInner) return undefined;
      const resolved = await build.resolve(args.path, { resolveDir: args.resolveDir, kind: args.kind, pluginData: { bcInner: true } });
      if (resolved.errors.length > 0) return { errors: resolved.errors };
      const file = path.relative(root, resolved.path).split(path.sep).join("/");
      if (!mainInputs.has(file)) return { path: resolved.path };
      return { path: SHARED_PREFIX + file, external: true };
    });
  };
  const result = await esbuild.build({
    ...hostOptions(root),
    entryPoints: [path.join(root, CHUNK_ENTRY)],
    plugins: [{ name: "bc-tasks-shared", setup: shareFrom }],
  });
  // The same chunk as ESM, unminified, only to read the names it takes from the bundle.
  const esm = await esbuild.build({
    ...hostOptions(root),
    entryPoints: [path.join(root, CHUNK_ENTRY)],
    format: "esm",
    minify: false,
    metafile: false,
    plugins: [{ name: "bc-tasks-shared", setup: shareFrom }],
  });
  return {
    code: hermesInterop(result.outputFiles[0].text, "Tasks chunk"),
    inputs: liveInputs(result.metafile),
    shared: sharedNames(esm.outputFiles[0].text),
  };
}

/** `shared` with `more` added, or null when `more` adds nothing. */
function mergeShared(shared, more) {
  let grew = false;
  const merged = new Map(shared);
  for (const [file, names] of more) {
    const known = merged.get(file);
    if (known === "*") continue;
    if (names === "*") {
      merged.set(file, "*");
      grew = true;
      continue;
    }
    const next = new Set(known ?? []);
    for (const name of names) next.add(name);
    if (!known || next.size !== known.size) {
      merged.set(file, next);
      grew = true;
    }
  }
  return grew ? merged : null;
}

/**
 * Both builds, repeated until the bundle holds every module the chunk takes
 * from it. Returns the bundle and chunk code, the chunk's id (a hash of its
 * code, which the bundle is built with), and what each holds.
 */
export async function buildClient({ root = ROOT } = {}) {
  const esbuild = loadEsbuild(root);
  let shared = new Map();
  for (let round = 0; round < 8; round++) {
    const main = await buildMain(esbuild, root, shared, "pending");
    const chunk = await buildChunk(esbuild, root, main.inputs);
    const grown = mergeShared(shared, chunk.shared);
    if (!grown) {
      const chunkId = createHash("sha256").update(chunk.code).digest("hex").slice(0, 16);
      const final = await buildMain(esbuild, root, shared, chunkId);
      return { main: final.code, mainInputs: final.inputs, chunk: chunk.code, chunkInputs: chunk.inputs, chunkId, shared };
    }
    shared = grown;
  }
  throw new Error("build-client: the shared modules did not settle");
}

/** The entry Paseo compiles: the bundle as a string, evaluated with the host's `require`. */
export function clientEntry(main) {
  return [
    "// Generated by scripts/build-client.mjs at install. Do not edit or commit.",
    "// The client bundle, minified, kept in a string so the host's compile",
    "// passes it through as it is; see the script.",
    "declare const require: (id: string) => unknown;",
    "const bundle = { exports: {} as { default?: unknown } };",
    `const factory = new Function("require", "module", "exports", ${JSON.stringify(main)});`,
    "factory(require, bundle, bundle.exports);",
    // A function declaration, not `export default bundle.exports.default`: the
    // host's eager interop copies the exports before this module's body runs,
    // when only hoisted declarations hold their value.
    "export default function contribute(client: unknown): unknown {",
    "  return (bundle.exports.default as (client: unknown) => unknown)(client);",
    "}",
    "",
  ].join("\n");
}

/** The server's copy of the chunk (`server/tasks-chunk.ts`). */
export function chunkModule(chunkId, chunk) {
  return [
    "// Generated by scripts/build-client.mjs at install. Do not edit or commit.",
    `export const TASKS_CHUNK = { id: ${JSON.stringify(chunkId)}, code: ${JSON.stringify(chunk)} } as { id: string; code: string } | null;`,
    "",
  ].join("\n");
}

/**
 * Whether `root` is where Paseo runs a managed install's build steps:
 * `$PASEO_HOME/plugins/.staging/<uuid>/checkout` for Git, or
 * `.../.staging/<uuid>/node_modules/<package>` for npm (Paseo's
 * `managed-source.ts`), optionally followed by the plugin's subdirectory.
 */
export function isStagingRoot(root) {
  const posix = path.resolve(root).split(path.sep).join("/");
  return /\/plugins\/\.staging\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(?:checkout|node_modules\/(?:@[^/]+\/)?[^/]+)(?:\/.*)?$/i.test(posix);
}

const kb = (text) => `${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`;

// Only prune a managed staging directory. A checkout must keep its source and dependencies.
export const INSTALL_PRUNE = [
  ".github", "client", "docs", "index.client.tsx", "node_modules", "package-lock.json",
  "scripts", "test", "vitest.config.ts", "vitest.integration.config.ts",
];

export const INSTALL_KEEP = [
  ".git", ".gitignore", "LICENSE", "OVERVIEW.md", "README.md",
  "assets", "index.client.ts", "index.server.ts", "package.json", "paseo-plugin.json", "server", "shared", "tsconfig.json",
];

async function main() {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf("--out");
  const install = args.includes("--install");
  const staging = isStagingRoot(ROOT);
  if (install && !staging && !args.includes("--force")) {
    throw new Error(`build-client: --install writes index.client.ts, which shadows index.client.tsx; ${ROOT} is not a Paseo install (use --out <dir>, or --force)`);
  }
  const built = await buildClient();
  const entry = clientEntry(built.main);
  const server = chunkModule(built.chunkId, built.chunk);
  console.log(`build-client: bundle ${kb(entry)}, Tasks chunk ${kb(built.chunk)} (${built.chunkId}), ${built.shared.size} shared modules`);
  if (install) {
    writeFileSync(path.join(ROOT, "index.client.ts"), entry);
    writeFileSync(path.join(ROOT, "server", "tasks-chunk.ts"), server);
    const remove = staging ? INSTALL_PRUNE : [];
    // esbuild keeps its service process running from node_modules/@esbuild/<platform>,
    // and Windows refuses to delete a running executable (EPERM). Stop it first; the
    // retries cover the moment until the killed process lets go of the file.
    if (remove.length > 0) await loadEsbuild(ROOT).stop();
    // Last, once everything is written: this removes the script itself too.
    // Deleting entry by entry keeps the prune best-effort, so one locked path
    // (antimalware scan, open handle) warns instead of aborting half-way and
    // leaving a checkout that `plugin update` cannot repair (a directory source
    // never re-runs this script's build).
    const removed = [];
    for (const entry of remove) {
      try {
        rmSync(path.join(ROOT, entry), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
        removed.push(entry);
      } catch (err) {
        console.warn(`build-client: could not remove ${entry}: ${err.message}`);
      }
    }
    if (removed.length > 0) console.log(`build-client: removed ${removed.join(", ")}`);
  } else if (outIndex >= 0) {
    const out = path.resolve(args[outIndex + 1] ?? "");
    mkdirSync(out, { recursive: true });
    writeFileSync(path.join(out, "index.client.ts"), entry);
    writeFileSync(path.join(out, "tasks-chunk.ts"), server);
  }
}

// Node preserves directory aliases in argv but resolves them in the module URL.
if (process.argv[1] && path.relative(realpathSync(process.argv[1]), fileURLToPath(import.meta.url)) === "") {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
