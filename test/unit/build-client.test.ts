import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { TASKS_CHUNK } from "../../server/tasks-chunk";
import type { ClientBuild } from "../../scripts/build-client.mjs";

const root = path.resolve(__dirname, "../..");

let builtOnce: Promise<ClientBuild> | undefined;
async function clientBuild(): Promise<ClientBuild> {
  const { buildClient } = await import("../../scripts/build-client.mjs");
  builtOnce ??= buildClient();
  return builtOnce;
}

describe("install build", () => {
  it("keeps or removes every top-level entry of the repository on install, and keeps what Paseo reads", async () => {
    const { INSTALL_KEEP, INSTALL_PRUNE } = await import("../../scripts/build-client.mjs");
    const listed = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
    expect(listed.status).toBe(0);
    const tracked = new Set(listed.stdout.split("\0").filter((file) => file && existsSync(path.join(root, file))).map((file) => file.split("/")[0]!));
    // A new top-level entry has to be put on one side.
    expect([...tracked].filter((entry) => !INSTALL_KEEP.includes(entry) && !INSTALL_PRUNE.includes(entry))).toEqual([]);
    expect(INSTALL_KEEP.filter((entry) => INSTALL_PRUNE.includes(entry))).toEqual([]);
    // What Paseo reads at runtime, and what the install writes.
    for (const entry of [".git", "paseo-plugin.json", "package.json", "tsconfig.json", "index.server.ts", "index.client.ts", "server", "shared", "assets"]) {
      expect(INSTALL_KEEP).toContain(entry);
    }
    const manifest = JSON.parse(readFileSync(path.join(root, "paseo-plugin.json"), "utf8")) as { icon?: string; requirements: { paseo: string } };
    expect(manifest.requirements.paseo).toBe(">=0.17.0");
    expect(INSTALL_KEEP).toContain(manifest.icon!.split("/")[0]);
  });

  it("knows Paseo's staging directories and nothing else", async () => {
    const { isStagingRoot } = await import("../../scripts/build-client.mjs");
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
    for (const dir of [`/h/.paseo/plugins/.staging/${id}/checkout`, `/h/.paseo/plugins/.staging/${id}/checkout/sub`, `/h/plugins/.staging/${id}/node_modules/better-paseo`, `/h/plugins/.staging/${id}/node_modules/@scope/pkg`]) {
      expect(isStagingRoot(dir), dir).toBe(true);
    }
    for (const dir of ["/h/workspace/better-paseo", `/h/plugins/.staging/${id}`, `/h/plugins/.staging/not-a-uuid/checkout`, `/h/plugins/.staging/${id}/other`, `/h/plugins/better-paseo/${id}/checkout`, `/h/x/plugins/.staging/${id}/checkoutx`]) {
      expect(isStagingRoot(dir), dir).toBe(false);
    }
  });
  it("leaves no build in the checkout: index.client.ts would shadow the source, and the server chunk stays null", () => {
    expect(existsSync(path.join(root, "index.client.ts"))).toBe(false);
    expect(TASKS_CHUNK).toBeNull();
  });

  it("refuses to write an entry into a checkout", () => {
    const run = spawnSync(process.execPath, [path.join(root, "scripts/build-client.mjs"), "--install"], { cwd: root, encoding: "utf8" });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("is not a Paseo install");
    expect(existsSync(path.join(root, "index.client.ts"))).toBe(false);
  });

  it("runs as the manifest's last build step", () => {
    const manifest = JSON.parse(readFileSync(path.join(root, "paseo-plugin.json"), "utf8")) as { build: string[][] };
    expect(manifest.build.at(-1)).toEqual(["node", "scripts/build-client.mjs", "--install"]);
  });

  it("builds from gitFiles and stops esbuild before pruning staging so its executable can unlock", async () => {
    const { INSTALL_PRUNE } = await import("../../scripts/build-client.mjs");
    const temp = mkdtempSync(path.join(tmpdir(), "bp-install-"));
    try {
      const checkout = path.join(realpathSync(temp), "plugins/.staging/0f8fad5b-d9cb-469f-a165-70867728950e/checkout");
      mkdirSync(checkout, { recursive: true });
      const manifest = JSON.parse(readFileSync(path.join(root, "paseo-plugin.json"), "utf8")) as { gitFiles: string[]; icon: string; media: string[] };
      // Paseo includes the manifest automatically, then checks out only the selected paths.
      for (const entry of ["paseo-plugin.json", ...manifest.gitFiles]) {
        cpSync(path.join(root, entry), path.join(checkout, entry), { recursive: true });
      }
      for (const entry of ["test", "docs", "tools", "skills"]) {
        expect(existsSync(path.join(checkout, entry)), entry).toBe(false);
      }
      // Node resolves the module URL through directory aliases but keeps the launch path in argv.
      const alias = path.join(temp, "linked-checkout");
      symlinkSync(checkout, alias, "junction");
      const script = path.join(alias, "scripts/build-client.mjs");
      const lock = JSON.parse(readFileSync(path.join(checkout, "package-lock.json"), "utf8")) as {
        packages: Record<string, { dev?: boolean; os?: string[]; cpu?: string[] }>;
      };
      for (const [dir, pkg] of Object.entries(lock.packages)) {
        if (!dir || pkg.dev || (pkg.os && !pkg.os.includes(process.platform)) || (pkg.cpu && !pkg.cpu.includes(process.arch))) continue;
        cpSync(path.join(root, dir), path.join(checkout, dir), { recursive: true, dereference: true });
      }

      // Check stop order on every platform and native executable locking on Windows.
      const preload = path.join(temp, "locked-esbuild.cjs");
      writeFileSync(preload, `
        const assert = require("node:assert/strict");
        const fs = require("node:fs");
        const { createRequire, syncBuiltinESMExports } = require("node:module");
        const path = require("node:path");
        const { Worker } = require("node:worker_threads");
        const requireFromBuild = createRequire(process.argv[1]);
        const esbuild = requireFromBuild("esbuild");
        let stopped = false;
        require.cache[requireFromBuild.resolve("esbuild")].exports = {
          ...esbuild,
          async stop() {
            await esbuild.stop();
            stopped = true;
          },
        };
        const rmSync = fs.rmSync;
        function holdWindowsExecutable() {
          // A second esbuild service keeps the real executable mapped briefly after stop().
          const signal = new Int32Array(new SharedArrayBuffer(4));
          const hold = () => {
            const { workerData: { modulePath, signal } } = require("node:worker_threads");
            const esbuild = require(modulePath);
            esbuild.transform("1").then(() => {
              Atomics.store(signal, 0, 1);
              Atomics.notify(signal, 0);
              Atomics.wait(signal, 0, 1, 10_000);
              setTimeout(() => esbuild.stop(), 500);
            }, (error) => {
              console.error(error);
              Atomics.store(signal, 0, -1);
              Atomics.notify(signal, 0);
            });
          };
          new Worker("(" + hold.toString() + ")()", {
            eval: true, execArgv: [], workerData: { modulePath: requireFromBuild.resolve("esbuild"), signal },
          });
          try {
            Atomics.wait(signal, 0, 0, 10_000);
            assert.equal(Atomics.load(signal, 0), 1, "the second esbuild service must be running");
            const binary = requireFromBuild.resolve("@esbuild/win32-" + process.arch + "/esbuild.exe");
            assert.throws(() => rmSync(binary), { code: /^(EPERM|EBUSY|EACCES)$/ });
          } finally {
            Atomics.store(signal, 0, 2);
            Atomics.notify(signal, 0);
          }
        }
        fs.rmSync = (target, options) => {
          if (target === path.join(process.cwd(), "node_modules")) {
            assert.ok(stopped, "EPERM: esbuild is still running");
            assert.ok(options.maxRetries > 0 && options.retryDelay > 0, "allow time for the executable to unlock");
            if (process.platform === "win32") holdWindowsExecutable();
          }
          rmSync(target, options);
        };
        syncBuiltinESMExports();
      `);
      const run = spawnSync(process.execPath, ["--require", preload, script, "--install"], {
        cwd: checkout, encoding: "utf8", timeout: 90_000,
      });
      expect(run.error).toBeUndefined();
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("build-client: bundle");
      expect(readdirSync(checkout).filter((entry) => INSTALL_PRUNE.includes(entry))).toEqual([]);
      for (const entry of [
        "index.client.ts", "index.server.ts", "tsconfig.json", "package.json", manifest.icon,
        "LICENSE", ...manifest.media,
      ]) {
        expect(existsSync(path.join(checkout, entry)), entry).toBe(true);
      }
    } finally {
      rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }, 120_000);

  it("keeps the reconnect bundle small and leaves chat features out of both builds", async () => {
    const built = await clientBuild();
    // The listing compares the minified main bundle with Better Paseo at fbf7c68.
    const original = 1_416_667;
    expect(Buffer.byteLength(built.main)).toBeLessThan(original * 0.065);
    const paths = [...built.mainInputs, ...built.chunkInputs];
    expect(paths.filter((file) => /^(?:client\/(?:live-renderers|timeline-order|tools\/(?:classify|summarize)|markdown\/|translation\/|details\/.*file-panel|chat-|plugin-update-indicator)|node_modules\/)/.test(file))).toEqual([]);
  });

  it("uses the built board once across two connections", async () => {
    const { main, chunk, chunkId } = await clientBuild();
    const { CHUNK_CACHE } = await import("../../client/tasks/chunk/remote-chunk");
    const modules: Record<string, unknown> = {
      "@getpaseo/plugin": await import("@getpaseo/plugin"),
      "@getpaseo/plugin/client": {},
      "@getpaseo/plugin/client/ui": { Modal: { Content: "ModalContent" } },
      "react": await import("react"),
      "react/jsx-runtime": await import("react/jsx-runtime"),
      "react-native": await import("./helpers/rn-mock"),
      "zod": await import("zod"),
    };
    const hostRequire = (name: string) => {
      if (!(name in modules)) throw new Error("Missing host module " + name);
      return modules[name];
    };
    const cache = globalThis as Record<string, unknown>;
    delete cache[CHUNK_CACHE];
    let fetches = 0;
    try {
      for (let connection = 0; connection < 2; connection++) {
        const bundle = { exports: {} as { default?: (host: unknown) => () => void } };
        new Function("require", "module", "exports", main)(hostRequire, bundle, bundle.exports);
        const ids = new Set<string>();
        const add = ({ id }: { id: string }) => {
          ids.add(id);
          return () => ids.delete(id);
        };
        let open: (() => void) | undefined;
        let screen: string | undefined;
        const stop = bundle.exports.default!({
          addSettingsScreen: add,
          addScreen: add,
          addSidebarHeaderItem: add,
          addCommandCenterItem(item: { id: string; onSelect(context: unknown): void }) {
            open = () => item.onSelect({ openScreen: ({ screenId }: { screenId: string }) => { screen = screenId; } });
            return add(item);
          },
          async rpc({ name }: { name: string }, input: { id?: string }) {
            if (name === "tasks.chunk") {
              fetches++;
              return { code: input.id === chunkId ? chunk : null };
            }
            return { status: "ready", revision: "1", values: { enabled: true } };
          },
        });
        try {
          await new Promise((resolve) => setTimeout(resolve, 0));
          expect(ids).toEqual(new Set(["tasks-settings", "tasks", "open-tasks"]));
          open!();
          expect(screen).toBe("tasks");
          await new Promise((resolve) => setTimeout(resolve, 0));
          expect((cache[CHUNK_CACHE] as { id?: string } | undefined)?.id).toBe(chunkId);
          expect(fetches).toBe(1);
        } finally {
          stop();
        }
        expect(ids.size).toBe(0);
      }
    } finally {
      delete cache[CHUNK_CACHE];
    }
  });

  it("splits the Tasks board off, shares every module both sides need, and copies none", async () => {
    const { clientEntry, chunkModule } = await import("../../scripts/build-client.mjs");
    const built = await clientBuild();
    for (const file of [
      "client/tasks/board/board-screen.tsx",
      "client/tasks/data/index.ts",
      "client/tasks/cards/task-card.tsx",
      "client/settings-page.tsx",
      "client/tasks/settings/board-preview.tsx",
      "client/i18n/settings-page-strings.ts",
    ]) {
      expect(built.mainInputs.has(file)).toBe(false);
      expect(built.chunkInputs.has(file)).toBe(true);
    }
    expect([...built.chunkInputs].filter((file) => built.mainInputs.has(file))).toEqual([]);
    // The stores both sides read are the bundle's.
    for (const file of ["client/tasks/board/enabled.ts", "client/tasks/board/params.ts", "client/tasks/board/carry.ts", "client/tasks/i18n.ts"]) {
      expect(built.shared.has(file)).toBe(true);
    }
    expect(built.main).toContain(JSON.stringify(built.chunkId));
    // The registry holds every name the chunk reads off a shared module: a missing one would be undefined at runtime.
    const missing: string[] = [];
    const requiredFiles = new Set<string>();
    // Read property accesses as code: a minified alias such as `zh` can also
    // occur inside a string.
    const accesses = new Map<string, Set<string>>();
    const visit = (node: ts.Node) => {
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
        const names = accesses.get(node.expression.text) ?? new Set<string>();
        names.add(node.name.text);
        accesses.set(node.expression.text, names);
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile("chunk.js", built.chunk, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS));
    for (const [, local, file] of built.chunk.matchAll(/([\w$]+)=(?:[\w$]+\()?require\("bc-shared:([^"]+)"\)/g)) {
      requiredFiles.add(file!);
      const names = built.shared.get(file!);
      if (!names) missing.push(`${file}: not shared`);
      if (!names || names === "*") continue;
      for (const name of accesses.get(local!) ?? []) if (!names.has(name)) missing.push(`${file}: ${name}`);
    }
    expect([...requiredFiles].sort()).toEqual([...built.shared.keys()].sort());
    expect(missing).toEqual([]);
    // No interop getter made in a loop: Hermes would give each the last export (build-client.mjs).
    for (const code of [built.main, built.chunk]) expect(code).not.toMatch(/\{get:\(\)=>[\w$]+\[[\w$]+\],enumerable:/);
    // Only the host's modules and the shared ones are required.
    const required = new Set([...built.chunk.matchAll(/require\("([^"]+)"\)/g)].map((match) => match[1]!));
    for (const id of required) expect(id.startsWith("bc-shared:") || /^(react|react-native|zod|@tanstack\/react-query|@getpaseo\/plugin)/.test(id)).toBe(true);
    // ASCII only: Hermes keeps a one-byte string only then (check-hermes.mjs).
    const entry = clientEntry(built.main);
    expect(/^[\x00-\x7f]*$/.test(entry)).toBe(true);
    expect(/^[\x00-\x7f]*$/.test(chunkModule(built.chunkId, built.chunk))).toBe(true);
  });
});

describe("shared names", () => {
  it("reads the names an ESM chunk imports from each shared module", async () => {
    const { sharedNames } = await import("../../scripts/build-client.mjs");
    const names = sharedNames([
      'import { a, b as c } from "bc-shared:x.ts";',
      'import def, { d } from "bc-shared:y.ts";',
      'import * as all from "bc-shared:z.ts";',
      'export { e } from "bc-shared:x.ts";',
      'export * from "bc-shared:w.ts";',
      'import "bc-shared:v.ts";',
      'import { "quoted" as q } from "bc-shared:u.ts";',
    ].join("\n"));
    expect(names.get("x.ts")).toEqual(new Set(["a", "b", "e"]));
    expect(names.get("y.ts")).toEqual(new Set(["d", "default"]));
    expect(names.get("z.ts")).toBe("*");
    expect(names.get("w.ts")).toBe("*");
    expect(names.get("v.ts")).toEqual(new Set());
    expect(names.get("u.ts")).toEqual(new Set(["quoted"]));
  });
});
