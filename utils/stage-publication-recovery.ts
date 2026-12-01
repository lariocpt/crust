import { createHash } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isMissingVersion, parseRegistryChannels, shouldPromote } from "./publish-bun-package";

export const RECOVERY_VERSION = "0.4.2";
export const RECOVERY_COMMIT = "e162bdd919d3f231775381f9696450bb7fb9020b";
const REGISTRY = "https://registry.npmjs.org";
const TAG = `release-${RECOVERY_VERSION}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PACKAGES = { native: "@lariocpt/crust-bun", site: "@lariocpt/crust-site" } as const;
const VALIDATION_ATTEMPTS = 61;

type Kind = keyof typeof PACKAGES;
type Phase = "stage" | "verify-approved";
type NpmResult = { code: number; stdout: string; stderr: string };
type Stage = {
  id: string;
  packageName: string;
  version: string;
  tag: string;
  shasum: string;
  status: string;
};
type Dependencies = {
  npm: (args: string[]) => Promise<NpmResult>;
  downloadStage: (id: string) => Promise<Uint8Array>;
  downloadPublic: (url: string) => Promise<Uint8Array>;
  pause: () => Promise<void>;
};
export type RecoveryResult = {
  state: "awaiting-approval" | "published";
  packageName: string;
  version: string;
  tag: string;
  integrity: string;
  shasum: string;
  stageId?: string;
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid registry object");
  }
  return value as Record<string, unknown>;
}

function publicationMetadata(text: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("invalid publication metadata: expected JSON object or singleton array");
  }
  // npm versions can wrap an exact-version lookup in an array. Never choose
  // from multiple entries: identity and digest checks below still apply.
  if (Array.isArray(value)) {
    if (value.length !== 1) throw new Error("ambiguous publication metadata");
    value = value[0];
  }
  return object(value);
}

function digest(bytes: Uint8Array, algorithm: "sha1" | "sha512"): string {
  const hash = createHash(algorithm).update(bytes);
  return algorithm === "sha1" ? hash.digest("hex") : `sha512-${hash.digest("base64")}`;
}

function stage(value: unknown): Stage {
  const item = object(value);
  for (const key of ["id", "packageName", "version", "tag", "shasum", "status"]) {
    if (typeof item[key] !== "string") throw new Error("invalid stage metadata");
  }
  if (!UUID.test(item.id as string)) throw new Error("invalid stage ID");
  return item as Stage;
}

function matchingStage(text: string, packageName: string): Stage | undefined {
  const items: unknown = JSON.parse(text);
  if (!Array.isArray(items)) throw new Error("invalid stage list");
  const stages = items.map(stage);
  if (
    stages.some((item) => item.packageName !== packageName) ||
    new Set(stages.map((item) => item.id)).size !== stages.length
  ) {
    throw new Error("ambiguous stage list");
  }
  const matches = stages.filter((item) => item.version === RECOVERY_VERSION);
  if (matches.length > 1) throw new Error("multiple stages for the recovery version");
  return matches[0];
}

async function download(url: string, authenticated: boolean): Promise<Uint8Array> {
  const response = await fetch(url, {
    redirect: "error",
    headers: authenticated ? { authorization: `Bearer ${process.env.NODE_AUTH_TOKEN}` } : {},
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`tarball download failed: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

const defaults: Dependencies = {
  npm: async (args) => {
    const child = Bun.spawn(["npm", ...args], {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, CI: "1" },
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { stdout, stderr, code };
  },
  downloadStage: (id) => download(`${REGISTRY}/-/stage/${id}/tarball`, true),
  downloadPublic: (url) => download(url, false),
  pause: () => new Promise((done) => setTimeout(done, 5_000)),
};

export async function recoverPublication(
  kind: Kind,
  archive: string,
  phase: Phase,
  dependencies: Dependencies = defaults,
): Promise<RecoveryResult> {
  if (!Object.hasOwn(PACKAGES, kind) || !["stage", "verify-approved"].includes(phase)) {
    throw new Error("invalid recovery package or phase");
  }
  if (!process.env.NODE_AUTH_TOKEN) throw new Error("publication token is required");
  const packageName = PACKAGES[kind];
  const path = resolve(archive);
  const bytes = await Bun.file(path).bytes();
  const integrity = digest(bytes, "sha512");
  const shasum = digest(bytes, "sha1");
  const result = { packageName, version: RECOVERY_VERSION, tag: TAG, integrity, shasum };
  const call = (args: string[]) => dependencies.npm([...args, "--registry", REGISTRY]);
  const requireCall = async (args: string[], operation: string) => {
    const response = await call(args);
    if (response.code !== 0)
      throw new Error(`${operation} failed: ${response.stderr || response.stdout}`);
    return response.stdout;
  };

  const publication = await call(["view", `${packageName}@${RECOVERY_VERSION}`, "--json"]);
  if (publication.code === 0) {
    const metadata = publicationMetadata(publication.stdout);
    const dist = object(metadata.dist);
    if (
      metadata.name !== packageName ||
      metadata.version !== RECOVERY_VERSION ||
      dist.integrity !== integrity ||
      (kind === "native" && metadata.gitCommit !== RECOVERY_COMMIT) ||
      (kind === "site" && object(metadata.crust).siteAdapter !== 1)
    ) {
      throw new Error("existing publication differs from verified recovery; refusing replacement");
    }
    if (typeof dist.tarball !== "string") throw new Error("missing public tarball URL");
    const url = new URL(dist.tarball);
    if (url.origin !== REGISTRY || url.username || url.password || url.hash) {
      throw new Error("unexpected public tarball URL");
    }
    // No authentication: a staged/private package must not count as publicly available.
    if (digest(await dependencies.downloadPublic(url.href), "sha512") !== integrity) {
      throw new Error("public tarball differs from verified recovery");
    }
    if (phase === "verify-approved") {
      // Caller serializes this read/compare/write with all other package publishers.
      const channels = parseRegistryChannels(
        await requireCall(["view", packageName, "dist-tags", "--json"], "channel lookup"),
      );
      if (channels[TAG] !== RECOVERY_VERSION)
        throw new Error("recovery release tag differs or is missing");
      if (shouldPromote(RECOVERY_VERSION, channels.latest)) {
        await requireCall(
          ["dist-tag", "add", `${packageName}@${RECOVERY_VERSION}`, "latest"],
          "channel promotion",
        );
        const promoted = parseRegistryChannels(
          await requireCall(["view", packageName, "dist-tags", "--json"], "channel verification"),
        );
        if (
          promoted[TAG] !== RECOVERY_VERSION ||
          shouldPromote(RECOVERY_VERSION, promoted.latest)
        ) {
          throw new Error("channel promotion is not visible; rerun verification");
        }
      }
    }
    return { ...result, state: "published" };
  }
  if (!isMissingVersion(publication.stdout)) throw new Error("registry lookup failed");
  if (phase === "verify-approved") {
    throw new Error("recovery version is not public; maintainer approval is required");
  }

  const list = async () =>
    matchingStage(
      await requireCall(["stage", "list", packageName, "--json"], "stage lookup"),
      packageName,
    );
  let pending = await list();
  if (!pending) {
    // Never retry an uncertain upload here. A later run inspects stages before uploading.
    await requireCall(
      ["stage", "publish", path, "--ignore-scripts", "--access", "public", "--tag", TAG, "--json"],
      "stage upload",
    );
    for (let attempt = 0; attempt < 5; attempt++) {
      pending = await list();
      if (pending) break;
      if (attempt < 4) await dependencies.pause();
    }
    if (!pending) throw new Error("uploaded stage not visible; inspect npm and rerun staging");
  }

  const id = pending.id;
  for (let attempt = 0; attempt < VALIDATION_ATTEMPTS; attempt++) {
    const details = stage(
      JSON.parse(await requireCall(["stage", "view", id, "--json"], "stage inspection")),
    );
    if (
      details.id !== id ||
      details.packageName !== packageName ||
      details.version !== RECOVERY_VERSION ||
      details.tag !== TAG ||
      details.shasum !== shasum
    ) {
      throw new Error("existing stage differs from verified recovery; refusing replacement");
    }
    if (details.status === "staged" || details.status === "awaiting_approval") {
      if (digest(await dependencies.downloadStage(id), "sha512") !== integrity) {
        throw new Error(
          "staged tarball differs from verified recovery; refusing approval guidance",
        );
      }
      return { ...result, state: "awaiting-approval", stageId: id };
    }
    if (details.status !== "validating")
      throw new Error(`stage is not reviewable: ${details.status}`);
    if (attempt < VALIDATION_ATTEMPTS - 1) await dependencies.pause();
  }
  throw new Error(`stage ${id} is still validating; rerun staging after npm validation finishes`);
}

if (import.meta.main) {
  const [kind, archive, phase, ...extra] = process.argv.slice(2);
  if (
    !kind ||
    !Object.hasOwn(PACKAGES, kind) ||
    !archive ||
    !["stage", "verify-approved"].includes(phase) ||
    extra.length
  ) {
    throw new Error(
      "usage: stage-publication-recovery.ts native|site ARCHIVE stage|verify-approved",
    );
  }
  const result = await recoverPublication(kind as Kind, archive, phase as Phase);
  const message =
    result.state === "awaiting-approval"
      ? `AWAITING MAINTAINER APPROVAL — NOT PUBLISHED. Stage ID: \`${result.stageId}\`. Review in npmjs.com → Staged Packages and approve with your own 2FA.`
      : "Verified PUBLIC package bytes. Staging alone does not promote channels; verify-approved checks and promotes latest without regression.";
  console.log(JSON.stringify(result));
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `### ${result.packageName}@${result.version}\n\n${message}\n\nTag: \`${result.tag}\`\n\nSHA-1 (npm SHASUM): \`${result.shasum}\`\n\nSHA-512: \`${result.integrity}\`\n\n`,
    );
  }
}
