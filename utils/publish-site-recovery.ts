import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { isMissingVersion, shouldPromote } from "./publish-bun-package";

export const SITE_PACKAGE = "@crust/site";
const VERSION = "0.4.2";
const REGISTRY = "https://registry.npmjs.org";

type NpmRunner = (args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;

const runNpm: NpmRunner = async (args) => {
  const proc = Bun.spawn(["npm", ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, CI: "1" },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
};

export async function publishSiteRecovery(archive: string, npm: NpmRunner = runNpm): Promise<void> {
  if (!process.env.NODE_AUTH_TOKEN) throw new Error("publication token is required");
  const path = resolve(archive);
  const integrity = `sha512-${createHash("sha512")
    .update(await Bun.file(path).bytes())
    .digest("base64")}`;
  const call = (args: string[]) => npm([...args, "--registry", REGISTRY]);
  const view = await call(["view", `${SITE_PACKAGE}@${VERSION}`, "--json"]);
  if (view.code === 0) {
    const metadata = JSON.parse(view.stdout);
    if (
      metadata.name !== SITE_PACKAGE ||
      metadata.version !== VERSION ||
      metadata.crust?.siteAdapter !== 1 ||
      metadata.dist?.integrity !== integrity
    ) {
      throw new Error("existing site publication differs; refusing replacement");
    }
    console.log(`Verified existing immutable ${SITE_PACKAGE}@${VERSION}`);
  } else {
    if (!isMissingVersion(view.stdout)) {
      throw new Error(`site registry lookup failed: ${view.stderr || view.stdout}`);
    }
    const published = await call([
      "publish",
      path,
      "--ignore-scripts",
      "--access",
      "public",
      "--tag",
      `release-${VERSION}`,
    ]);
    if (published.code !== 0) throw new Error(`site publication failed: ${published.stderr}`);
  }
  const tags = await call(["view", SITE_PACKAGE, "dist-tags", "--json"]);
  if (tags.code !== 0) throw new Error(`site channel lookup failed: ${tags.stderr || tags.stdout}`);
  const channels = JSON.parse(tags.stdout);
  if (!channels || typeof channels !== "object" || Array.isArray(channels)) {
    throw new Error("invalid site registry channel map");
  }
  if (shouldPromote(VERSION, channels.latest)) {
    const promoted = await call(["dist-tag", "add", `${SITE_PACKAGE}@${VERSION}`, "latest"]);
    if (promoted.code !== 0) throw new Error(`site channel promotion failed: ${promoted.stderr}`);
    console.log(`Advanced ${SITE_PACKAGE} latest to ${VERSION}`);
  } else {
    console.log(`Preserved ${SITE_PACKAGE} latest=${channels.latest}`);
  }
}

if (import.meta.main) {
  const [archive, ...extra] = process.argv.slice(2);
  if (!archive || extra.length) throw new Error("usage: publish-site-recovery.ts ARCHIVE");
  await publishSiteRecovery(archive);
}
