import { sha256 } from "../source-kit/archive";
import type { Collected, Observation } from "./collect";
import { parseJsonc } from "./jsonc";
import { type SourceEvidence, sourceScope } from "./scope";

type Data = Record<string, unknown>;
export interface Reference {
  name: string;
  specifier: string;
  candidates: string[];
  resolution: "candidate" | "ambiguous" | "missing";
}
export interface Candidate {
  id: string;
  ecosystem: "cargo" | "npm" | "native" | "collected-only";
  name: string;
  identity: string;
  evidence: { input: string; sha256: string; location: string };
  dependencies: Reference[];
  notices: string[];
  noticeState: "matching-material-collected" | "needs-review" | "missing";
  targets: Record<string, "unknown">;
  reviewRequired: true;
}
const targetIds = ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64"];
function object(value: unknown, at: string): Data {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${at}: expected object`);
  return value as Data;
}
function text(value: unknown, at: string): string {
  if (typeof value !== "string" || !value) throw new Error(`${at}: expected text`);
  return value;
}
function strings(value: unknown, at: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new Error(`${at}: expected string array`);
  return value as string[];
}
export function reconcile(collection: Collected) {
  const { report, objects } = collection;
  const candidates: Candidate[] = [];
  const errors = [...report.errors];
  const notices = report.observations.filter((entry) => entry.item.role === "notice");
  const inputs = report.observations.filter((entry) => entry.item.role === "input");
  const sourceInputs: SourceEvidence[] = [];
  const used = new Set<string>();
  const gaps = [
    "Draft/unapproved: no runtime/source correspondence or license sufficiency established.",
    "All target inclusion is unknown; lockfiles include optional, build-only and platform-specific candidates.",
    "Native definitions are inspected as text, never executed; imports, generated inputs and conditional source closure need review.",
    "Cargo workspace/path dependencies need source-manifest traversal; this is not a complete dependency closure.",
    "Fallback lockfile entries do not establish generated-bundle reachability or copied-code provenance.",
    "Bun copyright, vendored buffer grant, WebKit/libarchive source notices and applicable NOTICE/exception decisions require review.",
    "MongoDB/site application dependencies are outside this Bun collection.",
  ];
  const verified = (entry: Observation) =>
    !entry.error && (entry.comparison === "exact" || entry.comparison === "whitespace-only");
  const add = (
    input: Observation, ecosystem: Candidate["ecosystem"], name: string, identity: string,
    id: string, location: string, matching: Observation[], provenIdentity = true,
  ): Candidate => {
    for (const notice of matching) used.add(notice.item.path);
    const row: Candidate = {
      id, ecosystem, name, identity,
      evidence: { input: input.item.path, sha256: input.selectedSha256 as string, location },
      dependencies: [], notices: matching.map((entry) => entry.item.path).sort(),
      noticeState: !matching.length ? "missing"
        : provenIdentity && matching.every(verified) ? "matching-material-collected" : "needs-review",
      targets: Object.fromEntries(targetIds.map((target) => [target, "unknown" as const])),
      reviewRequired: true,
    };
    candidates.push(row);
    return row;
  };
  const inputText = (entry: Observation): string => {
    if (entry.error || !entry.selectedSha256) throw new Error("input acquisition failed");
    const bytes = objects.get(entry.selectedSha256);
    if (!bytes || sha256(bytes) !== entry.selectedSha256) throw new Error("input bytes missing or changed");
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  };
  const reference = (name: string, specifier: string, found: string[]): Reference => ({
    name, specifier, candidates: found.sort(),
    resolution: !found.length ? "missing" : found.length === 1 ? "candidate" : "ambiguous",
  });
  for (const input of inputs) {
    try {
      const source = inputText(input);
      const path = input.item.path;
      sourceInputs.push({ path, sha256: input.selectedSha256 as string, text: source });
      if (path.startsWith("inputs/evidence/")) {
        // Documentary evidence is preserved, not interpreted as dependency closure.
        continue;
      } else if (path.endsWith("/Cargo.lock")) {
        const doc = object(Bun.TOML.parse(source), path);
        if (!Array.isArray(doc.package) || !doc.package.length) throw new Error("Cargo.lock has no packages");
        const rows = doc.package.map((value, index) => {
          const pkg = object(value, `package[${index}]`);
          const name = text(pkg.name, "package.name");
          const version = text(pkg.version, "package.version");
          const origin = pkg.source === undefined ? "workspace/path" : text(pkg.source, "package.source");
          const identity = `${name}@${version}`;
          const matching = notices.filter((entry) =>
            entry.item.component === `cargo:${name}` && entry.item.identity === identity);
          const row = add(input, "cargo", name, `${identity} (${origin})`,
            `cargo:${identity} (${origin})`, `package[${index}]`, matching);
          if (origin !== "registry+https://github.com/rust-lang/crates.io-index" && matching.length) row.noticeState = "needs-review";
          return { pkg, row, name, version, origin };
        });
        for (const { pkg, row } of rows) {
          row.dependencies = strings(pkg.dependencies, "package.dependencies").map((spec) => {
            const match = /^(\S+)(?: (\S+))?(?: \(([^)]+)\))?$/.exec(spec);
            if (!match) throw new Error(`unsupported Cargo dependency reference: ${spec}`);
            const [, name, version, origin] = match;
            return reference(name, spec, rows.filter((other) =>
              other.name === name && (!version || other.version === version) &&
              (!origin || other.origin === origin)).map((other) => other.row.id));
          });
        }
      } else if (path.endsWith("/bun.lock")) {
        const doc = object(parseJsonc(source), path);
        if (doc.lockfileVersion !== 1) throw new Error("unsupported Bun lockfile version");
        const packages = object(doc.packages, "packages");
        const rows = new Map<string, { row: Candidate; metadata: Data }>();
        for (const [location, value] of Object.entries(packages)) {
          if (!Array.isArray(value) || value.length < 3) throw new Error(`unsupported Bun package: ${location}`);
          const identity = text(value[0], "package identity");
          const match = /^(@[^/]+\/[^@]+|[^@]+)@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(identity);
          if (!match) throw new Error(`unsupported Bun package identity: ${identity}`);
          const name = match[1];
          const matching = notices.filter((entry) => entry.item.component === `npm:${name}` && entry.item.identity === identity);
          const row = add(input, "npm", name, identity, `npm:${location}=${identity}`,
            `packages[${JSON.stringify(location)}]`, matching);
          rows.set(location, { row, metadata: object(value[2], "package metadata") });
        }
        for (const [location, { row, metadata }] of rows) {
          for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
            if (metadata[field] === undefined) continue;
            for (const [name, spec] of Object.entries(object(metadata[field], field))) {
              let prefix = location;
              let found = rows.get(`${prefix}/${name}`);
              while (!found && prefix.includes("/")) {
                prefix = prefix.slice(0, prefix.lastIndexOf("/"));
                found = rows.get(`${prefix}/${name}`);
              }
              found ??= rows.get(name);
              row.dependencies.push(reference(name, `${field}: ${text(spec, "dependency specifier")}`,
                found ? [found.row.id] : []));
            }
          }
        }
      } else if (path.includes("/scripts/build/deps/") && path.endsWith(".ts")) {
        const name = input.item.component;
        const revisions = [...new Set([...source.matchAll(/["']([0-9a-f]{40})["']/g)].map((match) => match[1]))];
        const matching = notices.filter((entry) => entry.item.component === name);
        const row = add(input, "native", name, revisions.length ? revisions.join(",") : "unresolved",
          `native:${name}`, "text scan: quoted 40-hex revisions; not evaluated", matching, false);
        // Name-only associations never become verified runtime or source identities.
        row.dependencies = [...source.matchAll(/["'](patches\/[^"']+)["']/g)]
          .map((match) => reference("patch", match[1], []));
      } else if (path.endsWith("/Cargo.toml")) {
        const doc = object(Bun.TOML.parse(source), path);
        const sections: [string, unknown][] = [
          ["dependencies", doc.dependencies], ["build-dependencies", doc["build-dependencies"]],
        ];
        if (doc.workspace) {
          const workspace = object(doc.workspace, "workspace");
          sections.push(["workspace.dependencies", workspace.dependencies]);
        }
        if (doc.target) {
          for (const [target, value] of Object.entries(object(doc.target, "target"))) {
            const table = object(value, target);
            for (const section of ["dependencies", "build-dependencies"]) sections.push([`target.${target}.${section}`, table[section]]);
          }
        }
        for (const [section, value] of sections) {
          if (value === undefined) continue;
          for (const [name, declaration] of Object.entries(object(value, section))) {
            const row = add(input, "cargo", name,
              typeof declaration === "string" ? declaration : JSON.stringify(object(declaration, name)),
              `cargo-declaration:${path}:${section}:${name}`, section, [], false);
            row.dependencies = [reference(name, row.identity, candidates.filter((other) =>
              other.id.startsWith(`cargo:${name}@`)).map((other) => other.id))];
          }
        }
      } else errors.push(`unsupported analysis input: ${path}`);
    } catch (error) {
      errors.push(`${input.item.path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const notice of notices) {
    if (!used.has(notice.item.path)) {
      add(notice, "collected-only", notice.item.component, notice.item.identity,
        `collected:${notice.item.path}`, "collection catalog; not runtime inclusion evidence", [notice], false);
    }
  }
  const ids = new Set<string>();
  for (const candidate of candidates) {
    if (ids.has(candidate.id)) errors.push(`duplicate candidate identity: ${candidate.id}`);
    ids.add(candidate.id);
  }
  candidates.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return {
    schemaVersion: 1, kind: "crust.redistribution-reconciliation",
    status: "draft-unapproved", catalogSha256: report.catalogSha256,
    sourceScope: sourceScope(sourceInputs),
    sourceEvidence: inputs.filter((entry) => entry.item.path.startsWith("inputs/evidence/"))
      .map((entry) => ({
        path: entry.item.path, identity: entry.item.identity, url: entry.item.url,
        sha256: entry.selectedSha256, error: entry.error,
        interpretation: "source evidence only; not runtime inclusion or approval",
      })),
    summary: {
      candidates: candidates.length,
      missingNoticeCandidates: candidates.filter((row) => row.noticeState === "missing").length,
      missingNoticeBreakdown: {
        cargoDeclarations: candidates.filter((row) => row.noticeState === "missing" && row.id.startsWith("cargo-declaration:")).length,
        cargoWorkspaceOrPath: candidates.filter((row) => row.noticeState === "missing" && row.id.startsWith("cargo:") && row.identity.endsWith("(workspace/path)")).length,
        cargoExternalLockEntries: candidates.filter((row) => row.noticeState === "missing" && row.id.startsWith("cargo:") && !row.identity.endsWith("(workspace/path)")).length,
        npmInstallationLocations: candidates.filter((row) => row.noticeState === "missing" && row.ecosystem === "npm").length,
        npmUniqueIdentities: new Set(candidates.filter((row) => row.noticeState === "missing" && row.ecosystem === "npm").map((row) => row.identity)).size,
        nativeDefinitions: candidates.filter((row) => row.noticeState === "missing" && row.ecosystem === "native").length,
        interpretation: "Overlapping source/declaration/install-location views, not confirmed independent shipped omissions.",
      },
      ambiguousReferences: candidates.flatMap((row) => row.dependencies).filter((ref) => ref.resolution === "ambiguous").length,
      unresolvedReferences: candidates.flatMap((row) => row.dependencies).filter((ref) => ref.resolution === "missing").length,
    },
    errors, gaps, candidates,
  };
}
