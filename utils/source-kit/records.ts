import { checkIds, type RecordKind, type Schema, schemas } from "./schemas";

// Dynamic JSON is checked against a closed schema before semantic access.
// biome-ignore lint/suspicious/noExplicitAny: validated JSON documents have heterogeneous nested fields.
export type Document = Record<string, any>;

export function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

export function portablePath(value: string, at = value): void {
  if (
    value !== value.normalize("NFC") ||
    /[\x00-\x1f\x7f\\:]/.test(value) ||
    value.split("/").some((part) => !part || part === "." || part === ".." || /[. ]$/.test(part)) ||
    value.startsWith("/") ||
    value.split("/").some((part) => /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(part))
  ) {
    fail(at, "unsafe or non-portable relative POSIX path");
  }
}

export function immutableUrl(value: string, channel: string, at: string): void {
  const url = new URL(value);
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    fail(at, "invalid URL encoding");
  }
  if (
    url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
    /(^|\/)(latest|main|master|HEAD)(\/|$)/i.test(path) ||
    /\/(actions\/artifacts|archive\/refs\/heads)\//i.test(path) ||
    (channel === "github" && (
      url.hostname !== "github.com" || !/^\/[^/]+\/[^/]+\/releases\/download\/[^/]+\/[^/]+$/.test(path)
    ))
  ) {
    fail(at, "expected immutable, credential-free channel HTTPS URL");
  }
}

/** A bounded JSON parser that rejects duplicate keys before JSON.parse can erase them. */
export function parseJson(text: string): unknown {
  if (Buffer.byteLength(text) > 16 * 1024 * 1024) fail("$", "record exceeds 16 MiB");
  let i = 0;
  const whitespace = () => {
    while (i < text.length && /[ \t\r\n]/.test(text[i])) i++;
  };
  const string = (): string => {
    const start = i++;
    while (i < text.length) {
      if (text[i] === "\\") i += 2;
      else if (text[i++] === '"') return JSON.parse(text.slice(start, i));
    }
    return fail("$", "unterminated JSON string");
  };
  const value = (depth: number): void => {
    if (depth > 64) fail("$", "JSON nesting exceeds 64");
    whitespace();
    if (text[i] === "{") {
      i++;
      whitespace();
      const keys = new Set<string>();
      if (text[i] !== "}") {
        while (true) {
          whitespace();
          if (text[i] !== '"') fail("$", "expected object key");
          const key = string();
          if (keys.has(key)) fail("$", `duplicate JSON key ${JSON.stringify(key)}`);
          keys.add(key);
          whitespace();
          if (text[i++] !== ":") fail("$", "expected colon");
          value(depth + 1);
          whitespace();
          if (text[i] !== ",") break;
          i++;
        }
      }
      if (text[i++] !== "}") fail("$", "expected closing object");
    } else if (text[i] === "[") {
      i++;
      whitespace();
      if (text[i] !== "]") {
        while (true) {
          value(depth + 1);
          whitespace();
          if (text[i] !== ",") break;
          i++;
        }
      }
      if (text[i++] !== "]") fail("$", "expected closing array");
    } else if (text[i] === '"') string();
    else {
      const token = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));
      if (!token) fail("$", "invalid JSON value");
      i += token[0].length;
    }
  };
  value(0);
  whitespace();
  if (i !== text.length) fail("$", "trailing JSON input");
  return JSON.parse(text);
}

function matches(schema: Schema, value: unknown, at: string, draft: boolean): void {
  if (value === null && draft && schema.const === undefined) return;
  if (schema.anyOf) {
    if (!schema.anyOf.some((item) => {
      try {
        matches(item, value, at, draft);
        return true;
      } catch {
        return false;
      }
    })) fail(at, "does not match an allowed schema");
    return;
  }
  if ("const" in schema && value !== schema.const) fail(at, `expected ${schema.const}`);
  if (schema.enum && !schema.enum.includes(value)) fail(at, "unknown enum value");
  if (!schema.type) return;
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) fail(at, "expected object");
    const data = value as Record<string, unknown>;
    for (const key of schema.required ?? []) {
      if (!Object.hasOwn(data, key)) fail(`${at}.${key}`, "required field missing");
    }
    for (const [key, item] of Object.entries(data)) {
      const child = Object.hasOwn(schema.properties ?? {}, key) ? schema.properties?.[key] : undefined;
      if (child) matches(child, item, `${at}.${key}`, draft);
      else if (schema.additionalProperties === false) fail(`${at}.${key}`, "undeclared field");
      else if (typeof schema.additionalProperties === "object") {
        matches(schema.additionalProperties, item, `${at}.${key}`, draft);
      }
    }
  } else if (schema.type === "array") {
    if (!Array.isArray(value)) fail(at, "expected array");
    if (value.length < (schema.minItems ?? 0)) fail(at, "too few entries");
    if (schema.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) {
      fail(at, "duplicate entries");
    }
    value.forEach((item, index) => matches(schema.items ?? {}, item, `${at}[${index}]`, draft));
  } else if (schema.type === "string") {
    if (typeof value !== "string" || !value.trim()) fail(at, "expected nonempty string");
    if (value.length < (schema.minLength ?? 0)) fail(at, "string too short");
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) fail(at, "invalid string format");
    if (schema.format === "relative-path") portablePath(value, at);
    if (!draft && /(?:\b(?:TODO|TBD|UNKNOWN|PLACEHOLDER)\b)|<[^>]+>|\.\.\./i.test(value)) {
      fail(at, "placeholder is not allowed in a complete record");
    }
    if (schema.format === "date-time") {
      if (
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString().replace(".000Z", "Z") !==
          value.replace(/\.(\d{1,2})Z$/, (_, digits) => `.${digits.padEnd(3, "0")}Z`).replace(".000Z", "Z")
      ) fail(at, "expected valid RFC 3339 UTC timestamp");
    }
    if (schema.format === "https") {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) {
          fail(at, "expected credential-free HTTPS URL");
        }
      } catch {
        fail(at, "expected credential-free HTTPS URL");
      }
    }
  } else if (schema.type === "integer") {
    if (
      typeof value !== "number" || !Number.isSafeInteger(value) ||
      value < (schema.minimum ?? Number.MIN_SAFE_INTEGER) ||
      value > (schema.maximum ?? Number.MAX_SAFE_INTEGER)
    ) fail(at, "expected safe integer in range");
  } else if (typeof value !== schema.type) fail(at, `expected ${schema.type}`);
}

export function sortedUnique(items: Document[] | string[], key: string, at: string): void {
  const names: string[] = items.map((item) => typeof item === "string" ? item : item[key]);
  const folded = names.map((name) => name.toLowerCase().normalize("NFC"));
  if (new Set(folded).size !== names.length) fail(at, `duplicate/case-colliding ${key}`);
  if (names.some((name, i) => i > 0 && names[i - 1] > name)) fail(at, `must be sorted by ${key}`);
}

export function walk(value: unknown, visit: (item: Document, at: string) => void, at = "$"): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) value.forEach((item, index) => walk(item, visit, `${at}[${index}]`));
  else {
    visit(value, at);
    for (const [key, item] of Object.entries(value)) {
      if (key !== "extensions") walk(item, visit, `${at}.${key}`);
    }
  }
}

function semantics(doc: Document): void {
  walk(doc, (item, at) => {
    for (const key of ["path", "memberPath", "assetPath", "receiptPath", "executablePath"]) {
      if (typeof item[key] === "string") portablePath(item[key], `${at}.${key}`);
    }
    if (item.outcome) {
      if (item.outcome === "fail") fail(at, "failed validation check");
      if (Date.parse(item.finishedAt) < Date.parse(item.startedAt)) fail(at, "check finishes before it starts");
      if (item.outcome === "not-applicable" && !item.reason) fail(at, "inapplicability requires reason");
    }
    if (item.files) sortedUnique(item.files, "path", `${at}.files`);
    if (item.requires) sortedUnique(item.requires, "id", `${at}.requires`);
  });
  if (doc.kind === "crust.bun-source-kit") {
    if (!doc.components.length || !doc.targets.length || !doc.files.length) fail("$", "empty kit inventory");
    sortedUnique(doc.components, "id", "$.components");
    sortedUnique(doc.targets, "id", "$.targets");
    const components = new Map<string, Document>(doc.components.map((item: Document) => [item.id, item]));
    for (const id of ["bun", "webkit"]) {
      if (!components.has(id)) fail("$.components", `missing ${id} component`);
    }
    if (
      components.get("bun")?.role !== "runtime" ||
      components.get("bun")?.source.revision.kind !== "git" ||
      components.get("bun")?.source.revision.value !== doc.runtime.sourceRevision ||
      components.get("webkit")?.role !== "library"
    ) fail("$.components", "runtime/source identity or required component role mismatch");
    for (const component of components.values()) {
      for (const required of component.requires) {
        if (!components.has(required)) fail("$.components", `unknown dependency ${required}`);
      }
    }
    for (const target of doc.targets) {
      sortedUnique(target.componentIds, "id", "$.targets.componentIds");
      const selected = new Set(target.componentIds);
      for (const required of ["bun", "webkit"]) {
        if (!selected.has(required)) fail("$.targets", `target missing ${required}`);
      }
      for (const id of selected) {
        const component = components.get(id as string);
        if (!component) fail("$.targets", `unknown component ${id}`);
        for (const required of component.requires) {
          if (!selected.has(required)) fail("$.targets", `dependency closure missing ${required}`);
        }
      }
      if (target.platform.os === "darwin" && target.platform.abi !== "system") {
        fail("$.targets.platform", "darwin ABI must be system");
      }
    }
  } else if (doc.kind === "crust.bun-source-validation") {
    if (!doc.runtimes.length || !doc.files.length) fail("$", "empty validation inventory");
    sortedUnique(doc.runtimes, "id", "$.runtimes");
    sortedUnique(doc.runtimes.map((runtime: Document) => runtime.runtimeSha256).sort(), "id", "$.runtimes");
    for (const runtime of doc.runtimes) {
      for (const id of checkIds) {
        if (id !== "tinycc-modification" && runtime.checks[id].outcome !== "pass") {
          fail("$.runtimes.checks", `${id} must pass`);
        }
      }
    }
  } else if (doc.kind === "crust.bun-source-approval") {
    if (doc.decision !== "approved") fail("$.decision", "approval was not granted");
    sortedUnique(doc.evidence, "path", "$.evidence");
    sortedUnique(doc.runtimeSha256s, "sha256", "$.runtimeSha256s");
    sortedUnique(doc.licenseAssessment, "componentId", "$.licenseAssessment");
    sortedUnique(doc.deliveryPolicy.channels, "channel", "$.deliveryPolicy.channels");
  } else if (doc.kind === "crust.bun-source-receipt") {
    sortedUnique(doc.evidence, "path", "$.evidence");
    const assets = [doc.sourceKit, ...doc.evidence, doc.approval];
    const seen = new Set<string>();
    for (const location of doc.deliveryLocations) {
      immutableUrl(location.url, location.channel, "$.deliveryLocations.url");
      const basename = decodeURIComponent(new URL(location.url).pathname.split("/").pop() as string);
      if (basename !== location.assetPath) fail("$.deliveryLocations", "URL basename differs from asset path");
      const key = `${location.channel}:${location.assetPath}`;
      if (seen.has(key) || !assets.some((asset) => asset.path === location.assetPath)) {
        fail("$.deliveryLocations", "duplicate or unknown asset location");
      }
      seen.add(key);
    }
    for (const channel of new Set(doc.deliveryLocations.map((item: Document) => item.channel))) {
      for (const asset of assets) {
        if (!seen.has(`${channel}:${asset.path}`)) fail("$.deliveryLocations", "incomplete channel assets");
      }
    }
  } else if (doc.kind === "crust.bun-source-delivery") {
    if (!doc.release.public && !doc.release.lan) fail("$.release", "missing channel identity");
    sortedUnique(doc.assets, "path", "$.assets");
    sortedUnique(doc.loadedArtifacts, "assetPath", "$.loadedArtifacts");
    const assets = new Map<string, Document>(doc.assets.map((asset: Document) => [asset.path, asset]));
    const referenced = new Set<string>();
    const releasePrefixes = new Map<string, string>();
    for (const asset of assets.values()) {
      sortedUnique(asset.locations, "channel", "$.assets.locations");
      for (const location of asset.locations) {
        immutableUrl(location.url, location.channel, "$.assets.locations.url");
        const parts = new URL(location.url).pathname.split("/").map(decodeURIComponent);
        if (parts[parts.length - 1] !== asset.path) {
          fail("$.assets.locations", "URL basename differs from asset path");
        }
        if (location.channel === "github" && parts[parts.length - 2] !== doc.release.public?.tag) {
          fail("$.assets.locations", "URL tag differs from release identity");
        }
        if (!doc.release[location.channel === "github" ? "public" : "lan"]) {
          fail("$.release", "asset channel lacks release identity");
        }
        const url = new URL(location.url);
        const prefix = `${url.origin}${url.pathname.slice(0, url.pathname.lastIndexOf("/") + 1)}`;
        const previous = releasePrefixes.get(location.channel);
        if (previous !== undefined && previous !== prefix) {
          fail("$.assets.locations", "assets on a channel must share one release URL prefix");
        }
        releasePrefixes.set(location.channel, prefix);
      }
    }
    for (const mapping of doc.loadedArtifacts) {
      sortedUnique(mapping.evidencePaths, "path", "$.loadedArtifacts.evidencePaths");
      const edges: [string, string][] = [
        [mapping.assetPath, "loaded-archive"],
        [mapping.sourceKitPath, "source-kit"],
        [mapping.approvalPath, "approval"],
        ...mapping.evidencePaths.map((path: string): [string, string] => [path, "evidence"]),
      ];
      for (const [path, role] of edges) {
        if (assets.get(path)?.role !== role) fail("$.loadedArtifacts", `missing/wrong-role asset ${path}`);
        referenced.add(path);
      }
      for (const location of assets.get(mapping.assetPath)?.locations ?? []) {
        for (const [path] of edges) {
          if (!assets.get(path)?.locations.some((item: Document) => item.channel === location.channel)) {
            fail("$.assets", "source/evidence/approval unavailable on binary channel");
          }
        }
      }
    }
    if (referenced.size !== assets.size) fail("$.assets", "unmapped asset");
    for (const asset of assets.values()) {
      if (asset.role === "loaded-archive" &&
          !doc.loadedArtifacts.some((mapping: Document) => mapping.assetPath === asset.path)) {
        fail("$.loadedArtifacts", "unmapped loaded archive");
      }
    }
  }
}

export function validateRecord(
  text: string,
  options: { allowDraft?: boolean; kind?: RecordKind } = {},
): Document {
  const parsed = parseJson(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) fail("$", "expected record");
  const doc = parsed as Document;
  const finite = (value: unknown): void => {
    if (typeof value === "number" && !Number.isFinite(value)) fail("$", "non-finite JSON number");
    if (Array.isArray(value)) value.forEach(finite);
    else if (value && typeof value === "object") Object.values(value).forEach(finite);
  };
  finite(parsed);
  if (!Object.hasOwn(schemas, doc.kind)) fail("$.kind", "unknown record kind");
  if (options.kind && doc.kind !== options.kind) fail("$.kind", `expected ${options.kind}`);
  const draft = doc.status === "draft" && options.allowDraft === true;
  matches(schemas[doc.kind as RecordKind], doc, "$", draft);
  if (doc.extensions) {
    for (const key of Object.keys(doc.extensions)) {
      if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[a-z0-9._-]+$/.test(key)) {
        fail("$.extensions", "extension keys must be namespaced (org.example/name)");
      }
    }
  }
  if (draft) {
    if (!Array.isArray(doc.unresolved) || !doc.unresolved.length) fail("$.unresolved", "draft needs blockers");
    for (const blocker of doc.unresolved) {
      if (!blocker || !blocker.id || !blocker.description || blocker.blocksPublication !== true) {
        fail("$.unresolved", "draft blockers must be concrete");
      }
    }
    return doc;
  }
  if (doc.status !== "complete") fail("$.status", "draft record is not publication-valid");
  if (doc.unresolved.length) fail("$.unresolved", "complete record has unresolved blockers");
  semantics(doc);
  return doc;
}
