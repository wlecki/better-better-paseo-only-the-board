#!/usr/bin/env node
// Compile the source or the split install build with React Native's Hermes compiler.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
let entry = path.resolve(root, option("entry", "index.client.tsx"));
const keep = args.includes("--keep");
// `--built`: what an install compiles instead (`scripts/build-client.mjs`):
// the minified bundle inside a generated `index.client.ts`, and the Tasks
// chunk the plugin server sends. Both run through `new Function`, so hermesc
// compiles each on its own.
const installBuild = args.includes("--built") ? await import("./build-client.mjs").then((m) => m.buildClient({ root }).then((b) => ({ ...b, entry: m.clientEntry(b.main) }))) : null;
if (installBuild) {
  const builtDir = mkdtempSync(path.join(tmpdir(), "bc-built-"));
  entry = path.join(builtDir, "index.client.ts");
  writeFileSync(entry, installBuild.entry);
}

const PLATFORM_DIR = { darwin: "osx-bin", linux: "linux64-bin", win32: "win64-bin" }[process.platform];
const EXE = process.platform === "win32" ? ".exe" : "";
const rnRequire = createRequire(path.join(root, "package.json"));
let rnPackage;
try {
  rnPackage = rnRequire.resolve("react-native/package.json");
} catch {
  console.error("check:hermes: react-native is not installed; run `npm ci`");
  process.exit(2);
}
if (!PLATFORM_DIR) {
  console.error(`check:hermes: no hermesc for ${process.platform}`);
  process.exit(2);
}

// The devDependency's compiler: React Native 0.86 (Paseo 0.13) runs Hermes V1
// and takes its hermesc from the `hermes-compiler` package; 0.81 and older
// carried one in `sdks/hermesc`. V1 publishes no VM to run a bundle in.
function currentHermesc() {
  try {
    const compiler = createRequire(rnPackage).resolve("hermes-compiler/package.json");
    return path.join(path.dirname(compiler), "hermesc", PLATFORM_DIR, `hermesc${EXE}`);
  } catch {
    return path.join(path.dirname(rnPackage), "sdks", "hermesc", PLATFORM_DIR, `hermesc${EXE}`);
  }
}

const compilers = [{ label: "Hermes V1", hermesc: currentHermesc() }];
for (const { hermesc } of compilers) {
  if (!existsSync(hermesc)) {
    console.error(`check:hermes: no hermesc for ${process.platform} at ${hermesc}`);
    process.exit(2);
  }
}

// --- 1. Bundle like the host -----------------------------------------------

const { buildSync } = createRequire(path.join(root, "package.json"))("esbuild");
const built = buildSync({
  entryPoints: [entry],
  bundle: true,
  format: "cjs",
  jsx: "automatic",
  platform: "neutral",
  target: "es2020",
  mainFields: ["module", "main"],
  supported: { "async-await": false },
  external: [
    "@getpaseo/plugin",
    "@getpaseo/plugin/client",
    "@getpaseo/plugin/client/ui",
    "@getpaseo/plugin/client/react-native",
    "@tanstack/react-query",
    "react",
    "react/jsx-runtime",
    "react-native",
    "zod",
  ],
  treeShaking: true,
  logLevel: "silent",
  write: false,
  sourcemap: "external",
  outfile: path.join(root, "client-bundle.js"),
  absWorkingDir: root,
});
const jsFile = built.outputFiles.find((file) => file.path.endsWith(".js"));
const mapFile = built.outputFiles.find((file) => file.path.endsWith(".map"));
// The host's two post-passes, verbatim in effect.
const PREFIX = "(function(require) {\nconst module = { exports: {} };\nconst exports = module.exports;\n";
const PREFIX_LINES = 3;
const body = jsFile.text.replaceAll("get: () => from[key]", "value: from[key]");
const bundle = `${PREFIX}${body}\nreturn module.exports;\n})`;

const dir = mkdtempSync(path.join(tmpdir(), "bc-hermes-"));
const bundlePath = path.join(dir, "client-bundle.js");
writeFileSync(bundlePath, bundle);

// --- 2. Compile with hermesc ------------------------------------------------

const VLQ = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Generated (1-based line, 0-based column) -> original "file:line:col", from a v3 source map. */
function sourceLocator(map) {
  const lines = map.mappings.split(";");
  return (line, column) => {
    const segments = lines[line - 1];
    if (segments === undefined) return null;
    // Fields other than the generated column are relative across the whole
    // map, so decode every line up to and including the target.
    let source = 0;
    let origLine = 0;
    let origCol = 0;
    let best = null;
    for (let index = 0; index < line; index++) {
      let genCol = 0;
      for (const segment of (lines[index] ?? "").split(",")) {
        if (!segment) continue;
        const fields = [];
        let value = 0;
        let shift = 0;
        for (const char of segment) {
          const digit = VLQ.indexOf(char);
          value += (digit & 31) << shift;
          if (digit & 32) {
            shift += 5;
          } else {
            fields.push(value & 1 ? -(value >> 1) : value >> 1);
            value = 0;
            shift = 0;
          }
        }
        genCol += fields[0];
        if (fields.length >= 4) {
          source += fields[1];
          origLine += fields[2];
          origCol += fields[3];
          if (index === line - 1 && genCol <= column) {
            best = `${map.sources[source]}:${origLine + 1}:${origCol + 1}`;
          }
        }
      }
    }
    return best;
  };
}
const locate = sourceLocator(JSON.parse(mapFile.text));
const bundleLines = bundle.split("\n");

// --- 1b. ASCII only ----------------------------------------------------------
// The engine keeps the source it evaluated. V8 stores a string one byte per
// character only while every character is Latin-1 (Hermes: ASCII), so one
// `–` anywhere doubles the whole bundle in memory: about 1.7 MB of heap on the
// web build, measured. esbuild escapes string literals itself; comments it
// keeps and regex literals reach the bundle as written, so write those with
// `\uXXXX` escapes or plain ASCII.
const nonAscii = [];
for (const [index, text] of jsFile.text.split("\n").entries()) {
  for (let column = 0; column < text.length; column++) {
    if (text.charCodeAt(column) > 0x7f) {
      nonAscii.push({ line: index + 1, column, char: text[column], text });
      break;
    }
  }
}
if (nonAscii.length > 0) {
  console.error(`check:hermes: FAIL — ${nonAscii.length} bundle line(s) with non-ASCII characters`);
  for (const { line, column, char, text } of nonAscii.slice(0, 20)) {
    const code = char.charCodeAt(0).toString(16).padStart(4, "0");
    console.error(`  near ${locate(line, column) ?? `bundle:${line}`}  U+${code.toUpperCase()}`);
    console.error(`    ${text.trim().slice(0, 160)}`);
  }
  process.exit(1);
}

/** A path under the repo relative to it; other paths in full. */
const shown = (file) => (path.relative(root, file).startsWith("..") ? file : path.relative(root, file));
for (const [index, { label, hermesc }] of compilers.entries()) {
  const compiled = spawnSync(hermesc, ["-emit-binary", "-out", path.join(dir, `client-${index}.hbc`), bundlePath], {
    encoding: "utf8",
  });
  if (compiled.status !== 0) {
    const pattern = /^(.*?):(\d+):(\d+): error: (.*)$/;
    const errors = (compiled.stderr || "")
      .split("\n")
      .map((line) => pattern.exec(line))
      .filter(Boolean);
    console.error(`check:hermes: FAIL — ${label} cannot compile ${path.relative(root, entry)} (${errors.length} error(s))`);
    for (const [, , lineText, colText, message] of errors.slice(0, 20)) {
      const line = Number(lineText);
      const column = Number(colText) - 1;
      const original = line > PREFIX_LINES ? locate(line - PREFIX_LINES, column) : null;
      console.error(`  ${original ?? "(bundle wrapper)"}  bundle:${line}:${column + 1}  ${message}`);
      console.error(`    ${(bundleLines[line - 1] ?? "").trim().slice(0, 160)}`);
    }
    if (errors.length === 0) console.error(compiled.stderr || compiled.stdout);
    console.error(`  bundle kept at ${bundlePath}`);
    process.exit(1);
  }
  console.log(`check:hermes: ${label} compile OK (${bundle.length} bytes, ${shown(hermesc)})`);
  if (installBuild) {
    for (const [name, code] of [["bundle", installBuild.main], ["Tasks chunk", installBuild.chunk]]) {
      const file = path.join(dir, `${name.replace(/\W+/g, "-")}.js`);
      writeFileSync(file, `(function (require, module, exports) {\n${code}\n})`);
      // Minified lines are long, and hermesc echoes each line it warns about.
      const result = spawnSync(hermesc, ["-emit-binary", "-out", `${file}.${index}.hbc`, file], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
      if (result.status !== 0) {
        console.error(`check:hermes: FAIL — ${label} cannot compile the built ${name} (minified; rebuild without minify to locate)`);
        const errors = (result.stderr || result.stdout || String(result.error)).split("\n").filter((line) => line.includes(": error:"));
        console.error(errors.slice(0, 20).map((line) => `  ${line.slice(0, 300)}`).join("\n"));
        console.error(`  kept at ${file}`);
        process.exit(1);
      }
    }
    console.log(`check:hermes: ${label} built bundle and Tasks chunk compile OK (chunk ${installBuild.chunk.length} bytes, ${installBuild.shared.size} shared modules)`);
  }
}

if (!keep) rmSync(dir, { recursive: true, force: true });
