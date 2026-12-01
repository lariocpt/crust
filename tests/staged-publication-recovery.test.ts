import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import {
  RECOVERY_COMMIT,
  RECOVERY_VERSION,
  recoverPublication,
} from "../utils/stage-publication-recovery";

const archive = new URL("../LICENSE", import.meta.url).pathname;
const bytes = await Bun.file(archive).bytes();
const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
const shasum = createHash("sha1").update(bytes).digest("hex");
const id = "1de6f3db-2ed9-4d72-b3dd-8f0e2b474a2f";
const registry = "https://registry.npmjs.org";
const tag = "release-0.4.2";
const savedToken = process.env.NODE_AUTH_TOKEN;

beforeEach(() => {
  process.env.NODE_AUTH_TOKEN = "test-only-not-a-real-token";
});
afterEach(() => {
  if (savedToken === undefined) delete process.env.NODE_AUTH_TOKEN;
  else process.env.NODE_AUTH_TOKEN = savedToken;
});

function harness(kind: "native" | "site" = "native") {
  const packageName = kind === "native" ? "@lariocpt/crust-bun" : "@lariocpt/crust-site";
  const details = {
    id,
    packageName,
    version: RECOVERY_VERSION,
    tag,
    shasum,
    status: "staged",
  };
  const metadata = {
    name: packageName,
    version: RECOVERY_VERSION,
    gitCommit: RECOVERY_COMMIT,
    crust: { siteAdapter: 1 },
    dist: { integrity, tarball: `${registry}/verified.tgz` },
  };
  const state = {
    published: false,
    pending: false,
    uploaded: false,
    channels: { [tag]: RECOVERY_VERSION, latest: "0.4.1" } as Record<string, string>,
    details,
    metadata,
    calls: [] as string[][],
    downloads: [] as string[],
    pauses: 0,
  };
  const dependencies = {
    npm: async (args: string[]) => {
      state.calls.push(args);
      expect(args.slice(-2)).toEqual(["--registry", registry]);
      let stdout = "{}";
      if (args[0] === "view" && args[1] === `${packageName}@${RECOVERY_VERSION}`) {
        return {
          code: state.published ? 0 : 1,
          stderr: "",
          stdout: JSON.stringify(state.published ? state.metadata : { error: { code: "E404" } }),
        };
      }
      if (args[0] === "stage" && args[1] === "list") {
        stdout = JSON.stringify(state.pending || state.uploaded ? [state.details] : []);
      } else if (args[0] === "stage" && args[1] === "publish") {
        state.uploaded = true;
      } else if (args[0] === "stage" && args[1] === "view") {
        stdout = JSON.stringify(state.details);
      } else if (args[0] === "view") {
        stdout = JSON.stringify(state.channels);
      } else if (args[0] === "dist-tag" && args[1] === "add") {
        state.channels.latest = RECOVERY_VERSION;
      }
      return { code: 0, stderr: "", stdout };
    },
    downloadStage: async (stageId: string) => {
      expect(stageId).toBe(id);
      state.downloads.push("stage");
      return bytes;
    },
    downloadPublic: async (url: string) => {
      expect(url).toBe(`${registry}/verified.tgz`);
      state.downloads.push("public");
      return bytes;
    },
    pause: async () => {
      state.pauses++;
    },
  };
  return { state, dependencies, packageName };
}

test("both recovery packages stage exact absolute archives without approval or promotion", async () => {
  for (const kind of ["native", "site"] as const) {
    const { state, dependencies, packageName } = harness(kind);
    expect(await recoverPublication(kind, archive, "stage", dependencies)).toEqual({
      state: "awaiting-approval",
      packageName,
      version: "0.4.2",
      tag,
      integrity,
      shasum,
      stageId: id,
    });
    expect(state.calls.find((args) => args[1] === "publish")).toEqual([
      "stage",
      "publish",
      resolve(archive),
      "--ignore-scripts",
      "--access",
      "public",
      "--tag",
      tag,
      "--json",
      "--registry",
      registry,
    ]);
    expect(state.calls.some((args) => args[0] === "publish" || args[0] === "dist-tag")).toBe(false);
    expect(state.calls.some((args) => args.includes("approve") || args.includes("reject"))).toBe(
      false,
    );
    expect(state.downloads).toEqual(["stage"]);
  }
});

test("retries reuse an exact pending stage and verify its downloaded bytes", async () => {
  for (const status of ["staged", "awaiting_approval"]) {
    const { state, dependencies } = harness();
    state.pending = true;
    state.details.status = status;
    const result = await recoverPublication("native", archive, "stage", dependencies);
    expect(result.stageId).toBe(id);
    expect(state.uploaded).toBe(false);
    expect(state.downloads).toEqual(["stage"]);
  }
});

test("stage conflicts, unknown statuses and altered staged tarballs fail without replacing", async () => {
  for (const change of [
    { id: "f8e7a45b-7a5f-4f31-8e6d-9dd1c6ef38c0" },
    { packageName: "@other/package" },
    { version: "0.4.3" },
    { tag: "latest" },
    { shasum: "0".repeat(40) },
    { status: "approved" },
  ]) {
    const { state, dependencies } = harness();
    state.pending = true;
    const npm = dependencies.npm;
    dependencies.npm = async (args) => {
      const response = await npm(args);
      if (args[0] === "stage" && args[1] === "view") {
        response.stdout = JSON.stringify({ ...state.details, ...change });
      }
      return response;
    };
    await expect(recoverPublication("native", archive, "stage", dependencies)).rejects.toThrow();
    expect(state.uploaded).toBe(false);
    expect(state.downloads).toEqual([]);
  }
  const { state, dependencies } = harness();
  state.pending = true;
  dependencies.downloadStage = async () => new Uint8Array([1, 2, 3]);
  await expect(recoverPublication("native", archive, "stage", dependencies)).rejects.toThrow(
    "staged tarball differs",
  );
  expect(state.uploaded).toBe(false);
});

test("stage listing is strict and permission failures never cause an upload", async () => {
  for (const stdout of [
    "not JSON",
    "{}",
    "null",
    "[null]",
    JSON.stringify([{ id: "not-a-uuid" }]),
  ]) {
    const { state, dependencies } = harness();
    const npm = dependencies.npm;
    dependencies.npm = async (args) =>
      args[0] === "stage" && args[1] === "list" ? { code: 0, stdout, stderr: "" } : npm(args);
    await expect(recoverPublication("native", archive, "stage", dependencies)).rejects.toThrow();
    expect(state.uploaded).toBe(false);
  }
  for (const variation of ["duplicate", "other-package", "duplicate-version"]) {
    const { state, dependencies } = harness();
    const npm = dependencies.npm;
    const other = {
      ...state.details,
      id: variation === "duplicate" ? id : "f8e7a45b-7a5f-4f31-8e6d-9dd1c6ef38c0",
      packageName: variation === "other-package" ? "@other/package" : state.details.packageName,
    };
    dependencies.npm = async (args) =>
      args[0] === "stage" && args[1] === "list"
        ? { code: 0, stdout: JSON.stringify([state.details, other]), stderr: "" }
        : npm(args);
    await expect(recoverPublication("native", archive, "stage", dependencies)).rejects.toThrow();
    expect(state.uploaded).toBe(false);
  }
  for (const operation of ["list", "publish", "view"]) {
    const { state, dependencies } = harness();
    const npm = dependencies.npm;
    dependencies.npm = async (args) =>
      args[0] === "stage" && args[1] === operation
        ? { code: 1, stdout: '{"error":{"code":"E403"}}', stderr: "permission denied" }
        : npm(args);
    await expect(recoverPublication("native", archive, "stage", dependencies)).rejects.toThrow(
      "failed",
    );
    expect(state.calls.some((args) => args[0] === "publish" || args[0] === "dist-tag")).toBe(false);
  }
});

test("validation polling is bounded and a later run can reuse the uploaded stage", async () => {
  const { state, dependencies } = harness();
  state.details.status = "validating";
  await expect(recoverPublication("native", archive, "stage", dependencies)).rejects.toThrow(
    "still validating",
  );
  expect(state.pauses).toBe(60);
  expect(state.downloads).toEqual([]);
  state.details.status = "staged";
  expect((await recoverPublication("native", archive, "stage", dependencies)).state).toBe(
    "awaiting-approval",
  );
  expect(state.calls.filter((args) => args[1] === "publish")).toHaveLength(1);

  const waiting = harness();
  waiting.state.pending = true;
  waiting.state.details.status = "validating";
  waiting.dependencies.pause = async () => {
    waiting.state.pauses++;
    if (waiting.state.pauses === 60) waiting.state.details.status = "awaiting_approval";
  };
  expect((await recoverPublication("native", archive, "stage", waiting.dependencies)).stageId).toBe(
    id,
  );
  expect(waiting.state.pauses).toBe(60);
  expect(waiting.state.uploaded).toBe(false);
});

test("an uncertain upload is never retried automatically", async () => {
  const { state, dependencies } = harness();
  const npm = dependencies.npm;
  dependencies.npm = async (args) =>
    args[0] === "stage" && args[1] === "list" ? { code: 0, stdout: "[]", stderr: "" } : npm(args);
  await expect(recoverPublication("native", archive, "stage", dependencies)).rejects.toThrow(
    "uploaded stage not visible",
  );
  expect(state.calls.filter((args) => args[1] === "publish")).toHaveLength(1);
  expect(state.pauses).toBe(4);
});

test("finalization refuses a version still awaiting approval without any stage commands", async () => {
  for (const kind of ["native", "site"] as const) {
    const { state, dependencies } = harness(kind);
    state.pending = true;
    await expect(
      recoverPublication(kind, archive, "verify-approved", dependencies),
    ).rejects.toThrow("maintainer approval is required");
    expect(state.calls).toHaveLength(1);
    expect(state.downloads).toEqual([]);
  }
});

test("public verification precedes channel promotion and never regresses latest", async () => {
  for (const kind of ["native", "site"] as const) {
    for (const latest of [undefined, "0.4.1", "0.4.2", "9.0.0"]) {
      const { state, dependencies } = harness(kind);
      state.published = true;
      state.channels = { [tag]: RECOVERY_VERSION, ...(latest ? { latest } : {}) };
      const npm = dependencies.npm;
      dependencies.npm = async (args) => {
        if (args[0] === "dist-tag") expect(state.downloads).toEqual(["public"]);
        return npm(args);
      };
      expect((await recoverPublication(kind, archive, "verify-approved", dependencies)).state).toBe(
        "published",
      );
      expect(state.calls.some((args) => args[0] === "stage" || args[0] === "publish")).toBe(false);
      expect(state.calls.filter((args) => args[0] === "dist-tag")).toHaveLength(
        latest === undefined || latest === "0.4.1" ? 1 : 0,
      );
    }
    const { state, dependencies } = harness(kind);
    state.published = true;
    expect((await recoverPublication(kind, archive, "stage", dependencies)).state).toBe(
      "published",
    );
    expect(state.calls).toHaveLength(1);
    expect(state.downloads).toEqual(["public"]);
  }
});

test("npm 12 singleton channel maps support verified promotion without regression", async () => {
  for (const kind of ["native", "site"] as const) {
    for (const latest of ["0.0.0-stage", "0.4.2", "9.0.0"]) {
      const { state, dependencies } = harness(kind);
      state.published = true;
      state.channels.latest = latest;
      const npm = dependencies.npm;
      dependencies.npm = async (args) => {
        const response = await npm(args);
        if (args[0] === "view" && args[2] === "dist-tags") {
          response.stdout = JSON.stringify([JSON.parse(response.stdout)]);
        }
        return response;
      };
      expect((await recoverPublication(kind, archive, "verify-approved", dependencies)).state).toBe(
        "published",
      );
      expect(state.downloads).toEqual(["public"]);
      expect(state.channels.latest).toBe(latest === "0.0.0-stage" ? RECOVERY_VERSION : latest);
      expect(state.calls.filter((args) => args[0] === "dist-tag")).toHaveLength(
        latest === "0.0.0-stage" ? 1 : 0,
      );
      expect(
        state.calls.filter((args) => args[0] === "view" && args[2] === "dist-tags"),
      ).toHaveLength(latest === "0.0.0-stage" ? 2 : 1);
    }
  }
});

test("ambiguous or invalid channel maps never promote either recovery package", async () => {
  for (const kind of ["native", "site"] as const) {
    for (const stdout of [
      "[]",
      "[null]",
      '[{"latest":"0.0.0-stage","release-0.4.2":"0.4.2"},{}]',
      '[{"latest":"0.0.0-stage"}]',
      '[{"latest":"invalid","release-0.4.2":"0.4.2"}]',
    ]) {
      const { state, dependencies } = harness(kind);
      state.published = true;
      const npm = dependencies.npm;
      dependencies.npm = async (args) => {
        const response = await npm(args);
        if (args[0] === "view" && args[2] === "dist-tags") response.stdout = stdout;
        return response;
      };
      await expect(
        recoverPublication(kind, archive, "verify-approved", dependencies),
      ).rejects.toThrow();
      expect(state.calls.some((args) => args[0] === "dist-tag")).toBe(false);
      expect(state.uploaded).toBe(false);
    }
  }
});

test("public identity and tarball mismatches cannot promote channels", async () => {
  for (const kind of ["native", "site"] as const) {
    for (const change of [
      { name: "@wrong/package" },
      { version: "0.4.1" },
      { dist: { integrity: "sha512-wrong", tarball: `${registry}/verified.tgz` } },
      ...(kind === "native" ? [{ gitCommit: "b".repeat(40) }] : [{ crust: { siteAdapter: 2 } }]),
    ]) {
      const { state, dependencies } = harness(kind);
      state.published = true;
      Object.assign(state.metadata, change);
      await expect(
        recoverPublication(kind, archive, "verify-approved", dependencies),
      ).rejects.toThrow("refusing replacement");
      expect(state.calls).toHaveLength(1);
      expect(state.downloads).toEqual([]);
    }
  }
  for (const tarball of [
    "https://other.example/package.tgz",
    "http://registry.npmjs.org/package.tgz",
    "https://user:secret@registry.npmjs.org/package.tgz",
    "https://registry.npmjs.org/package.tgz#fragment",
  ]) {
    const { state, dependencies } = harness();
    state.published = true;
    state.metadata.dist.tarball = tarball;
    await expect(
      recoverPublication("native", archive, "verify-approved", dependencies),
    ).rejects.toThrow("unexpected public tarball URL");
    expect(state.downloads).toEqual([]);
    expect(state.calls).toHaveLength(1);
  }
  const { state, dependencies } = harness();
  state.published = true;
  dependencies.downloadPublic = async () => new Uint8Array([1, 2, 3]);
  await expect(
    recoverPublication("native", archive, "verify-approved", dependencies),
  ).rejects.toThrow("public tarball differs");
  expect(state.calls).toHaveLength(1);
});

test("exact-version singleton metadata arrays retain all publication identity checks", async () => {
  for (const kind of ["native", "site"] as const) {
    const { state, dependencies } = harness(kind);
    state.published = true;
    const npm = dependencies.npm;
    dependencies.npm = async (args) => {
      const response = await npm(args);
      if (args[0] === "view" && args[1].includes("@0.4.2")) {
        response.stdout = JSON.stringify([JSON.parse(response.stdout)]);
      }
      return response;
    };
    expect((await recoverPublication(kind, archive, "verify-approved", dependencies)).state).toBe(
      "published",
    );
    expect(state.downloads).toEqual(["public"]);
    state.metadata.dist.integrity = "sha512-wrong";
    await expect(recoverPublication(kind, archive, "stage", dependencies)).rejects.toThrow(
      "refusing replacement",
    );
    expect(state.uploaded).toBe(false);
  }
});

test("malformed or ambiguous successful lookups never upload or promote", async () => {
  for (const text of ["", "not JSON", "null", "[]", "[null]", "[{}]", "[{},{}]", '"text"', "42"]) {
    const { state, dependencies } = harness();
    dependencies.npm = async (args) => {
      state.calls.push(args);
      return { code: 0, stdout: text, stderr: "" };
    };
    await expect(recoverPublication("native", archive, "stage", dependencies)).rejects.toThrow();
    expect(state.calls).toHaveLength(1);
    expect(state.downloads).toEqual([]);
    expect(state.uploaded).toBe(false);
  }
});

test("lookup, download, tag and promotion errors fail closed", async () => {
  for (const failure of ["E401", "E403", "E500", "malformed"]) {
    const { state, dependencies } = harness();
    dependencies.npm = async (args) => {
      state.calls.push(args);
      return {
        code: 1,
        stdout: failure === "malformed" ? "not JSON" : JSON.stringify({ error: { code: failure } }),
        stderr: "",
      };
    };
    await expect(recoverPublication("native", archive, "stage", dependencies)).rejects.toThrow(
      "registry lookup failed",
    );
    expect(state.calls).toHaveLength(1);
  }
  for (const failure of ["download", "lookup", "tags", "promotion", "readback"]) {
    const { state, dependencies } = harness();
    state.published = true;
    const npm = dependencies.npm;
    if (failure === "download") {
      dependencies.downloadPublic = async () => {
        throw new Error("download failed");
      };
    }
    if (failure === "tags") state.channels = { latest: "0.4.1" };
    dependencies.npm = async (args) =>
      (failure === "lookup" && args[0] === "view" && args[2] === "dist-tags") ||
      (failure === "promotion" && args[0] === "dist-tag")
        ? { code: 1, stdout: "", stderr: "failed" }
        : failure === "readback" && args[0] === "dist-tag"
          ? { code: 0, stdout: "", stderr: "" }
          : npm(args);
    await expect(
      recoverPublication("native", archive, "verify-approved", dependencies),
    ).rejects.toThrow();
    expect(state.uploaded).toBe(false);
  }
  delete process.env.NODE_AUTH_TOKEN;
  await expect(recoverPublication("native", archive, "stage")).rejects.toThrow("token is required");
});
