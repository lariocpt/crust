import { expect, test } from "bun:test";

type Step = {
  name?: string;
  run?: string;
  uses?: string;
  if?: string;
  with?: Record<string, unknown>;
};
type Workflow = {
  on: {
    push: { branches: string[] };
    workflow_dispatch: { inputs: Record<string, { options?: string[]; default?: string }> };
  };
  env: Record<string, string>;
  permissions: Record<string, string>;
  jobs: Record<
    string,
    {
      if?: string;
      needs?: string;
      concurrency?: { group: string; queue: string; "cancel-in-progress": boolean };
      steps: Step[];
    }
  >;
};

async function readWorkflow() {
  const text = await Bun.file(
    new URL("../.github/workflows/recover-v0.4.2.yml", import.meta.url),
  ).text();
  return { text, workflow: Bun.YAML.parse(text) as Workflow };
}

test("recovery pins original tested artifacts without runtime-release capabilities", async () => {
  const { text, workflow } = await readWorkflow();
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
  expect(commands).toContain("tests/staged-publication-recovery.test.ts");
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

test("npm recovery uses explicit staging and verification phases, never automated approval", async () => {
  const { text, workflow } = await readWorkflow();
  const inputs = workflow.on.workflow_dispatch.inputs;
  expect(inputs.phase).toMatchObject({ options: ["stage", "verify-approved"], default: "stage" });
  expect(inputs.package).toMatchObject({ options: ["both", "native", "site"], default: "both" });
  expect(inputs.staging_run).toBeDefined();
  expect(workflow.env.RECOVERY_PHASE).toBe(`\${{ inputs.phase || 'stage' }}`);
  for (const [job, kind] of [
    ["native-npm", "native"],
    ["site-npm", "site"],
  ]) {
    const steps = workflow.jobs[job].steps;
    expect(workflow.jobs[job].if).toContain(`inputs.package == '${kind}'`);
    expect(steps.find((step) => step.uses === "actions/setup-node@v4")?.with).toMatchObject({
      "node-version": "24.15.0",
      "registry-url": "https://registry.npmjs.org",
    });
    const commands = steps.map((step) => step.run ?? "").join("\n");
    expect(commands).toContain("npm install --global npm@12.2.3 --ignore-scripts");
    expect(commands).toContain(`utils/stage-publication-recovery.ts ${kind}`);
    expect(commands).toContain('"$RECOVERY_PHASE"');
    expect(commands).not.toContain("utils/publish-bun-package.ts");
    expect(commands).not.toContain("npm publish");
    expect(commands).not.toContain("dist-tag");
  }
  expect(workflow.jobs["native-github"].if).toContain("inputs.phase == 'stage'");
  const github = workflow.jobs["native-github"].steps.map((step) => step.run ?? "").join("\n");
  expect(github).toContain("utils/publish-bun-package.ts");
  expect(github).not.toContain("stage-publication-recovery.ts");
  expect(text).not.toContain("npm stage approve");
  expect(text).not.toContain("npm stage reject");
  expect(text).not.toContain("--otp");
  expect(text).toContain("AWAITING MAINTAINER APPROVAL, not published");
});

test("verification reuses the staging run's exact tarballs and never repacks them", async () => {
  const { workflow } = await readWorkflow();
  const steps = workflow.jobs.verify.steps;
  const provenance = steps.find((step) => step.name?.includes("approved-run provenance"))?.run;
  expect(provenance).toContain('[[ "$STAGING_RUN" =~ ^[1-9][0-9]*$ ]]');
  expect(provenance).toContain(".repository.full_name == $repo");
  expect(provenance).toContain('.path == ".github/workflows/recover-v0.4.2.yml"');
  expect(provenance).toContain('.status == "completed"');
  const packers = steps.filter((step) => step.run?.includes("npm pack"));
  expect(packers).toHaveLength(1);
  expect(packers[0].if).toBe("env.RECOVERY_PHASE == 'stage'");
  expect(packers[0].run).toContain(
    "verify-publication-recovery.py prepare-site release-source out/site-source",
  );
  expect(packers[0].run).toContain("npm pack ./out/site-source --ignore-scripts");
  expect(packers[0].run).not.toContain("npm pack ./release-source");
  const reuse = steps.find((step) => step.name?.includes("exact tarballs from"));
  expect(reuse?.if).toBe("env.RECOVERY_PHASE == 'verify-approved'");
  expect(reuse?.with).toMatchObject({
    name: "recovery-verified-packages",
    "run-id": `\${{ inputs.staging_run }}`,
    "github-token": `\${{ github.token }}`,
    path: "out",
  });
  const recheck = steps.find((step) => step.name === "Verify exact runtime-free recovery tarballs");
  expect(recheck?.if).toBeUndefined();
  expect(recheck?.run).toContain("native out/native/crust-bun.tgz");
  expect(recheck?.run).toContain("site out/lariocpt-crust-site-0.4.2.tgz release-source");
  expect(steps.indexOf(recheck as Step)).toBeGreaterThan(steps.indexOf(reuse as Step));
});
