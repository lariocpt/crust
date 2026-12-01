import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { validateRedistribution } from "../utils/release-readiness";

const root = resolve(import.meta.dir, "..");
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

test("publication readiness refuses absent external inputs", async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      "--config=/dev/null",
      join(root, "utils/release-readiness.ts"),
    ],
    {
      env: {
        ...process.env,
        CRUST_WEBSITE_DIR: "",
        CRUST_WEBSITE_COMMIT: "",
        CRUST_BUN_REDISTRIBUTION_DIR: "",
        CRUST_RELEASE_CHECK_BINARY: "",
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect(code).not.toBe(0);
  expect(stderr).toContain("publication is blocked");
});

test("reviewed Bun materials require exact hashes, complete licenses and source provision", async () => {
  const dir = await mkdtemp(join(tmpdir(), "crust redistribution gate "));
  dirs.push(dir);
  const files: Record<string, string> = {};
  for (const [name, text] of Object.entries({
    "LICENSE.md": "test upstream inventory",
    "SOURCE-PROVISION.md": "test matching source and relink provision",
    "LICENSES/test.txt": "test license text",
  })) {
    await Bun.write(join(dir, name), text);
    files[name] = new Bun.CryptoHasher("sha256").update(text).digest("hex");
  }
  await Bun.write(
    join(dir, "review.json"),
    JSON.stringify({
      bun: "1.4.4",
      reviewedBy: "test reviewer",
      sourceProvision: "test only",
      files,
    }),
  );
  await validateRedistribution(dir);
  await Bun.write(join(dir, "LICENSES/test.txt"), "changed after review");
  await expect(validateRedistribution(dir)).rejects.toThrow("unreviewed redistribution");
  await rm(join(dir, "SOURCE-PROVISION.md"));
  await expect(validateRedistribution(dir)).rejects.toThrow();
});

test("public release waits for readiness and archives before dependency-ordered npm publication", async () => {
  const release = await Bun.file(join(root, ".github/workflows/release.yml")).text();
  expect(release).toContain("needs: [readiness, loaded]");
  expect(release).toContain("needs: release");
  expect(release).toContain("bun utils/release-readiness.ts");
  expect(release).toContain('bun-version: "1.4.4"');
  expect(release.indexOf("Publish site dependency")).toBeLessThan(
    release.indexOf("Publish edition launchers"),
  );
  for (const platform of ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64"]) {
    expect(release).toContain(`platform: ${platform}`);
  }
  const lan = await Bun.file(join(root, "Jenkinsfile")).text();
  expect(lan.indexOf("stage('Edition artifacts and readiness')")).toBeLessThan(
    lan.indexOf("stage('Publish binary')"),
  );
  expect(lan.indexOf("stage('Publish binary')")).toBeLessThan(
    lan.indexOf("stage('Publish site and edition packages')"),
  );
  expect(lan).toContain("exact loaded archive row missing");
});

test("future releases replace Mongo edition production with gated loaded archives", async () => {
  const release = await Bun.file(join(root, ".github/workflows/release.yml")).text();
  expect(release).not.toContain("src/index-mongo.ts");
  expect(release).not.toContain("out/npm-mongo");
  expect(release).not.toContain("for variant in core mongo");
  expect(release).toContain("needs: readiness");
  expect(release).toContain("needs: [readiness, loaded]");
  expect(release).toContain("out/npm-core out/npm-loaded");
  expect(release).not.toContain("npm deprecate");
  expect(await Bun.file(join(root, "src/index-mongo.ts")).exists()).toBe(true);
  expect(await Bun.file(join(root, "install.sh")).text()).toContain("crust-mongo");
});
