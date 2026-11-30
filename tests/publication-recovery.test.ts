import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { publishSiteRecovery, SITE_PACKAGE } from "../utils/publish-site-recovery";

test("site recovery preserves exact immutable retries and never regresses latest", async () => {
  const archive = new URL("../LICENSE", import.meta.url).pathname;
  const integrity = `sha512-${createHash("sha512")
    .update(await Bun.file(archive).bytes())
    .digest("base64")}`;
  const original = process.env.NODE_AUTH_TOKEN;
  process.env.NODE_AUTH_TOKEN = "test-only";
  try {
    for (const existing of [false, true]) {
      for (const current of [undefined, "0.4.1", "0.4.2", "0.4.3"]) {
        const calls: string[][] = [];
        await publishSiteRecovery(archive, async (args) => {
          calls.push(args);
          expect(args.slice(-2)).toEqual(["--registry", "https://registry.npmjs.org"]);
          if (args[0] === "view" && args[1] === `${SITE_PACKAGE}@0.4.2`) {
            return {
              code: existing ? 0 : 1,
              stderr: "",
              stdout: JSON.stringify(
                existing
                  ? {
                      name: SITE_PACKAGE,
                      version: "0.4.2",
                      crust: { siteAdapter: 1 },
                      dist: { integrity },
                    }
                  : { error: { code: "E404" } },
              ),
            };
          }
          return {
            code: 0,
            stderr: "",
            stdout: args[0] === "view" ? JSON.stringify({ latest: current }) : "",
          };
        });
        const publications = calls.filter((args) => args[0] === "publish");
        expect(publications.length).toBe(existing ? 0 : 1);
        if (!existing) {
          expect(publications[0].slice(0, -2)).toEqual([
            "publish",
            resolve(archive),
            "--ignore-scripts",
            "--access",
            "public",
            "--tag",
            "release-0.4.2",
          ]);
        }
        expect(calls.filter((args) => args[0] === "dist-tag").length).toBe(
          current === undefined || current === "0.4.1" ? 1 : 0,
        );
      }
    }
  } finally {
    if (original === undefined) delete process.env.NODE_AUTH_TOKEN;
    else process.env.NODE_AUTH_TOKEN = original;
  }
});

test("site recovery fails closed on immutable mismatches and registry failures", async () => {
  const archive = new URL("../LICENSE", import.meta.url).pathname;
  const integrity = `sha512-${createHash("sha512")
    .update(await Bun.file(archive).bytes())
    .digest("base64")}`;
  const metadata = {
    name: SITE_PACKAGE,
    version: "0.4.2",
    crust: { siteAdapter: 1 },
    dist: { integrity },
  };
  const original = process.env.NODE_AUTH_TOKEN;
  process.env.NODE_AUTH_TOKEN = "test-only";
  try {
    for (const value of [
      { ...metadata, name: "wrong" },
      { ...metadata, version: "0.4.1" },
      { ...metadata, crust: { siteAdapter: 2 } },
      { ...metadata, dist: { integrity: "sha512-different" } },
    ]) {
      let calls = 0;
      await expect(
        publishSiteRecovery(archive, async () => {
          calls++;
          return { code: 0, stdout: JSON.stringify(value), stderr: "" };
        }),
      ).rejects.toThrow("refusing replacement");
      expect(calls).toBe(1);
    }
    for (const error of ["E401", "E403", "E500"]) {
      let calls = 0;
      await expect(
        publishSiteRecovery(archive, async () => {
          calls++;
          return { code: 1, stdout: JSON.stringify({ error: { code: error } }), stderr: "" };
        }),
      ).rejects.toThrow("registry lookup failed");
      expect(calls).toBe(1);
    }
    for (const failure of ["publish", "view", "dist-tag"]) {
      await expect(
        publishSiteRecovery(archive, async (args) => {
          if (args[0] === "view" && args[1] === `${SITE_PACKAGE}@0.4.2`) {
            return { code: 1, stdout: '{"error":{"code":"E404"}}', stderr: "" };
          }
          return {
            code: args[0] === failure ? 1 : 0,
            stdout: args[0] === "view" ? "{}" : "",
            stderr: "simulated",
          };
        }),
      ).rejects.toThrow("failed");
    }
    delete process.env.NODE_AUTH_TOKEN;
    await expect(publishSiteRecovery(archive)).rejects.toThrow("token is required");
  } finally {
    if (original === undefined) delete process.env.NODE_AUTH_TOKEN;
    else process.env.NODE_AUTH_TOKEN = original;
  }
});

test("recovery pins original tested artifacts without runtime-release capabilities", async () => {
  const text = await Bun.file(
    new URL("../.github/workflows/recover-v0.4.2.yml", import.meta.url),
  ).text();
  const workflow = Bun.YAML.parse(text) as {
    on: { push: { branches: string[] } };
    permissions: Record<string, string>;
    jobs: Record<
      string,
      {
        needs?: string;
        concurrency?: { group: string; queue: string; "cancel-in-progress": boolean };
        steps: { run?: string; uses?: string; with?: Record<string, unknown> }[];
      }
    >;
  };
  expect(workflow.on.push.branches).toEqual(["release/recover-v0.4.2"]);
  expect(workflow.permissions).toEqual({ contents: "read", actions: "read" });
  expect(Object.keys(workflow.jobs)).toEqual(["verify", "native-npm", "native-github", "site-npm"]);
  const verify = workflow.jobs.verify.steps;
  expect(verify.find((step) => step.uses === "actions/download-artifact@v4")?.with).toMatchObject({
    "artifact-ids": "15382612356",
    "run-id": "46428349165",
  });
  const commands = verify.map((step) => step.run ?? "").join("\n");
  expect(commands).toContain('.name == "test" or .name == "bun-package"');
  expect(commands).toContain("083b9b3ce0258b65cec3ff41a3acd3c841e12dd3a321493bdcba94437d83f28f");
  for (const [job, group] of [
    ["native-npm", "bun-native-npm"],
    ["native-github", "bun-native-mirror"],
    ["site-npm", "site-npm"],
  ]) {
    expect(workflow.jobs[job].needs).toBe("verify");
    expect(workflow.jobs[job].concurrency).toEqual({
      group,
      queue: "max",
      "cancel-in-progress": false,
    });
    const runs = workflow.jobs[job].steps.map((step) => step.run ?? "").join("\n");
    expect(runs).toContain("verify-publication-recovery.py");
    expect(runs).toContain("bun --no-env-file --config=/dev/null");
  }
  expect(text).not.toContain("gh release create");
  expect(text).not.toContain("build:loaded");
  expect(text).not.toContain("out/npm-");
});
