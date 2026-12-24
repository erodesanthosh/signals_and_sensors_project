import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmpOut = path.join(rootDir, ".tmp-dsp-test");
const dspDir = path.join(rootDir, "src", "lib", "dsp");
const tsFiles = fs
  .readdirSync(dspDir)
  .filter((f) => f.endsWith(".ts"))
  .map((f) => path.join(dspDir, f));

const tscBin = path.join(
  rootDir,
  "node_modules",
  "typescript",
  "bin",
  "tsc"
);

try {
  execFileSync(
    process.execPath,
    [
      tscBin,
      "--module",
      "commonjs",
      "--moduleResolution",
      "node",
      "--target",
      "es2022",
      "--esModuleInterop",
      "--outDir",
      tmpOut,
      ...tsFiles,
    ],
    { stdio: "inherit" }
  );

  execFileSync(
    process.execPath,
    ["--test", path.join(rootDir, "tests", "dsp.test.mjs")],
    {
      stdio: "inherit",
      env: { ...process.env, DSP_TEST_OUT: tmpOut },
    }
  );
} finally {
  fs.rmSync(tmpOut, { recursive: true, force: true });
}
