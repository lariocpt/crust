/** Local JSON Schema 2020-12 documents. No remote references or runtime dependencies. */
export interface Schema {
  $schema?: string;
  title?: string;
  type?: "object" | "array" | "string" | "integer" | "boolean" | "null";
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean | Schema;
  items?: Schema;
  minItems?: number;
  uniqueItems?: boolean;
  minLength?: number;
  pattern?: string;
  format?: "date-time" | "https" | "relative-path";
  minimum?: number;
  maximum?: number;
  const?: unknown;
  enum?: readonly unknown[];
  anyOf?: Schema[];
}

const text: Schema = { type: "string", minLength: 1 };
const id: Schema = { type: "string", pattern: "^[a-z0-9][a-z0-9._-]*$" };
const digest: Schema = { type: "string", pattern: "^[0-9a-f]{64}$" };
const revision: Schema = { type: "string", pattern: "^[0-9a-f]{40}$" };
const numericVersion = "(?:0|[1-9][0-9]*)";
const prereleaseId = "(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)";
const packageVersion: Schema = {
  type: "string",
  pattern: `^${numericVersion}\\.${numericVersion}\\.${numericVersion}(?:-${prereleaseId}(?:\\.${prereleaseId})*)?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?(?![\\s\\S])`,
};
const path: Schema = { type: "string", format: "relative-path", minLength: 1 };
const time: Schema = { type: "string", format: "date-time" };
const url: Schema = { type: "string", format: "https" };
const size: Schema = { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const literal = (value: unknown): Schema => ({ const: value });
const choice = (...values: string[]): Schema => ({ type: "string", enum: values });
const list = (items: Schema, minItems = 0): Schema => ({ type: "array", items, minItems });
const set = (items: Schema, minItems = 0): Schema => ({
  ...list(items, minItems),
  uniqueItems: true,
});
function object(properties: Record<string, Schema>, optional: string[] = []): Schema {
  return {
    type: "object",
    properties,
    required: Object.keys(properties).filter((key) => !optional.includes(key)),
    additionalProperties: false,
  };
}
const file = object({ path, sha256: digest, sizeBytes: size });
const member = object({ componentId: id, memberPath: path, sha256: digest, sizeBytes: size });
const input = { anyOf: [file, member] };
const channel = choice("github", "apps");
const location = object({ channel, url });
const receiptLocation = object({ channel, assetPath: path, url });
const checkIds = [
  "baseline-rebuild",
  "webkit-modification",
  "tinycc-modification",
  "loaded-smoke",
] as const;
export { checkIds };

const unresolved = object({ id, description: text, blocksPublication: literal(true) });
const envelope = (kind: string, properties: Record<string, Schema>): Schema => ({
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: `${kind} v1`,
  ...object(
    {
      schemaVersion: literal(1),
      kind: literal(kind),
      status: choice("draft", "complete"),
      ...properties,
      unresolved: list(unresolved),
      extensions: {
        type: "object",
        // Namespacing and JSON-safety are enforced by the semantic validator.
        additionalProperties: true,
      },
    },
    ["extensions"],
  ),
});

const component = object({
  id,
  role: choice("runtime", "library", "build-input"),
  source: object({
    repository: url,
    revision: {
      anyOf: [
        object({ kind: literal("git"), value: revision }),
        object({ kind: literal("package"), value: packageVersion }),
      ],
    },
    archive: file,
    upstreamUrl: url,
    acquiredAt: time,
  }),
  integration: object({
    baseState: choice("upstream-fork", "upstream"),
    downstreamPatches: list(input),
    buildDefinitionFiles: list(input, 1),
  }),
  licenseFiles: list(file, 1),
  modificationNoticeFiles: list(file),
  requires: set(id),
});
const checks = object(Object.fromEntries(checkIds.map((key) => [key, file])));
const target = object({
  id,
  platform: object({
    os: choice("linux", "darwin"),
    arch: choice("x64", "arm64"),
    abi: text,
    cpuVariant: id,
    minimumOs: text,
  }),
  componentIds: set(id, 1),
  recipe: file,
  toolchain: file,
  prerequisites: list(
    object({
      name: text,
      versionConstraint: text,
      provisioning: text,
      classification: choice("system", "toolchain"),
      rationale: text,
    }),
  ),
  networkPolicy: object({
    mode: literal("offline-after-prerequisites"),
    prerequisiteAllowlist: list(object({ url, purpose: text })),
  }),
  checks,
});

const result = object(
  {
    outcome: choice("pass", "fail", "not-applicable"),
    startedAt: time,
    finishedAt: time,
    report: file,
    logs: list(file, 1),
    reason: text,
  },
  ["reason"],
);
const runtime = object({
  id,
  targetId: id,
  runtimeSha256: digest,
  runtimeSizeBytes: size,
  reportedRevision: revision,
  origin: {
    anyOf: [
      object({ kind: literal("executable"), url, acquiredAt: time }),
      object({
        kind: literal("archive"),
        url,
        acquiredAt: time,
        distributionSha256: digest,
        executablePath: path,
      }),
      object({
        kind: literal("docker"),
        url,
        acquiredAt: time,
        imageDigest: { type: "string", pattern: "^sha256:[0-9a-f]{64}$" },
        executablePath: path,
      }),
    ],
  },
  buildProvenance: file,
  checks: object(Object.fromEntries(checkIds.map((key) => [key, result]))),
});
const assessment = object({
  componentId: id,
  applicableTerms: text,
  route: literal("full-source"),
  exceptions: text,
  permissionsConclusion: text,
  noticesConclusion: text,
  noAdditionalModificationNotices: { type: "boolean" },
});
const applicability = object({
  targetId: id,
  checkId: choice(...checkIds),
  reason: text,
});
const asset = object({
  path,
  sha256: digest,
  sizeBytes: size,
  role: choice("source-kit", "evidence", "approval", "loaded-archive"),
  locations: list(location, 1),
});
const mapping = object({
  assetPath: path,
  targetId: id,
  runtimeSha256: digest,
  receiptPath: literal("runtime/licenses/source-kit.json"),
  receiptSha256: digest,
  sourceKitPath: path,
  evidencePaths: set(path, 1),
  approvalPath: path,
});

/**
 * Schemas describe record structure. validateRecord adds semantic checks; validateDelivery
 * binds these claims to local bytes. Draft nulls are supported only by authoring mode.
 */
export const schemas = {
  "crust.bun-source-kit": envelope("crust.bun-source-kit", {
    kitId: id,
    runtime: object({ name: literal("bun"), version: text, sourceRevision: revision }),
    deliveryMethod: literal("full-source"),
    components: list(component),
    targets: list(target),
    files: list(file),
  }),
  "crust.bun-source-validation": envelope("crust.bun-source-validation", {
    sourceKit: file,
    runtimes: list(runtime),
    files: list(file),
  }),
  "crust.bun-source-approval": envelope("crust.bun-source-approval", {
    sourceKit: file,
    evidence: list(file, 1),
    runtimeSha256s: set(digest, 1),
    reviewer: object({ name: text, organization: text, reviewedAt: time }),
    decision: choice("approved", "rejected"),
    licenseAssessment: list(assessment, 1),
    acceptedInapplicability: list(applicability),
    deliveryPolicy: object({
      owner: text,
      contact: text,
      audience: text,
      channels: set(channel, 1),
      retentionBasis: text,
      minimumRetention: text,
      legalHold: text,
      restoration: text,
    }),
  }),
  "crust.bun-source-receipt": envelope("crust.bun-source-receipt", {
    kitId: id,
    targetId: id,
    runtimeSha256: digest,
    sourceKit: file,
    evidence: list(file, 1),
    approval: file,
    deliveryLocations: list(receiptLocation, 1),
  }),
  "crust.bun-source-delivery": envelope("crust.bun-source-delivery", {
    release: object(
      {
        crustCommit: revision,
        public: object({ version: text, tag: text }),
        lan: object({ appsVersion: text, npmVersion: text }),
      },
      ["public", "lan"],
    ),
    assets: list(asset, 1),
    loadedArtifacts: list(mapping, 1),
  }),
} satisfies Record<string, Schema>;

export type RecordKind = keyof typeof schemas;
