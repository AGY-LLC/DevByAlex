import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../../", import.meta.url));
const dependencies = fileURLToPath(new URL("node_modules/", import.meta.url));

test("the installed TypeScript profile runs in the project's real linters and survives DBA updates", (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "devbyalex-typescript-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const source = join(scratch, "devbyalex");
  const app = join(scratch, "fixture app");
  mkdirSync(source);
  mkdirSync(app);
  for (const entry of ["install.sh", "skills", "agents", "templates", "knowledge", ".claude-plugin"]) {
    cpSync(join(repository, entry), join(source, entry), { recursive: true });
  }

  const install = (...options) => execFileSync("bash", [join(source, "install.sh"), app, ...options]);
  const profile = join(app, "config", "devbyalex");
  install();
  assert.equal(existsSync(profile), false);
  install("--update", "--with-typescript-checks");

  for (const name of ["eslint-typescript.mjs", "tsconfig.strict.json"]) {
    const installed = readFileSync(join(profile, name), "utf8");
    const original = readFileSync(join(repository, "templates", "quality", name), "utf8");
    assert.equal(installed, original);
  }

  const lintProfile = join(profile, "eslint-typescript.mjs");
  const editedProfile = readFileSync(lintProfile, "utf8").replace('name: "devbyalex/typescript"', 'name: "fixture/typescript"');
  writeFileSync(lintProfile, editedProfile);
  install("--update", "--with-typescript-checks");
  install("--uninstall");
  assert.equal(readFileSync(lintProfile, "utf8"), editedProfile);
  assert.equal(existsSync(join(app, ".claude", "templates")), false);

  symlinkSync(dependencies, join(app, "node_modules"), "dir");
  writeFileSync(join(app, "eslint.config.mjs"), `
import tseslint from "typescript-eslint";
import quality from "./config/devbyalex/eslint-typescript.mjs";

export default [
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "@typescript-eslint": tseslint.plugin },
  },
  quality,
];
`);
  writeFileSync(join(app, "tsconfig.json"), JSON.stringify({
    extends: "./config/devbyalex/tsconfig.strict.json",
    compilerOptions: { noEmit: true, types: [] },
    files: ["valid.ts"],
  }));
  writeFileSync(join(app, "valid.ts"), `
export function length(value: unknown): number {
  return typeof value === "string" ? value.length : 0;
}

// @ts-expect-error this fixture checks that documented type exceptions work
export const fixture: number = "invalid";
`);

  const run = (cli, ...args) => spawnSync(process.execPath, [join(dependencies, cli), ...args], {
    cwd: app,
    encoding: "utf8",
  });
  const lint = (...files) => run("eslint/bin/eslint.js", "--format", "json", ...files);
  const typecheck = () => run("typescript/bin/tsc", "-p", "tsconfig.json");
  const validLint = lint("valid.ts");
  assert.equal(validLint.status, 0, validLint.stdout + validLint.stderr);
  const validTypes = typecheck();
  assert.equal(validTypes.status, 0, validTypes.stdout + validTypes.stderr);

  writeFileSync(join(app, "invalid.ts"), `
let limit = 1;
export const maximum = limit;
export function unsafe(value: any) {
  try { return value.amount; } catch {}
}
// @ts-ignore
export const ignored: string = 8;
// @ts-expect-error
export const undocumented: number = "invalid";
// eslint-disable-next-line prefer-const
export const unchanged = true;
`);
  const invalidLint = lint("invalid.ts");
  assert.equal(invalidLint.status, 1, invalidLint.stdout + invalidLint.stderr);
  const [{ messages }] = JSON.parse(invalidLint.stdout);
  assert.deepEqual(messages.map(({ ruleId }) => ruleId).sort(), [
    null,
    "@typescript-eslint/ban-ts-comment",
    "@typescript-eslint/ban-ts-comment",
    "@typescript-eslint/no-explicit-any",
    "no-empty",
    "prefer-const",
  ].sort());
  assert.ok(messages.some(({ message }) => message.startsWith("Unused eslint-disable directive")));

  writeFileSync(join(app, "valid.ts"), "export function length(value: string | null) { return value.length; }\n");
  const invalidTypes = typecheck();
  assert.notEqual(invalidTypes.status, 0, invalidTypes.stdout + invalidTypes.stderr);
  assert.match(invalidTypes.stdout, /TS18047: 'value' is possibly 'null'/);
});
