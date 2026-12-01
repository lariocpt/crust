import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function install(args: string[], version?: string) {
  const dir = await mkdtemp(join(tmpdir(), "crust-legacy-installer-"));
  dirs.push(dir);
  const bytes = await Bun.file("/bin/echo").arrayBuffer();
  const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  const platform = process.platform === "darwin" ? "darwin" : "linux";
  const asset = `crust-${platform}-${process.arch}${args.includes("crust-mongo") ? "-mongo" : ""}`;
  const requests: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push(path);
      if (path === "/SHA256SUMS") return new Response(`${hash}  ${asset}\n`);
      if (path === `/${asset}`) return new Response(bytes);
      return new Response("not found", { status: 404 });
    },
  });
  try {
    const child = Bun.spawn(
      ["/bin/bash", join(root, "install.sh"), "--dir", join(dir, "bin"), ...args],
      {
        env: {
          HOME: dir,
          PATH: "/usr/bin:/bin",
          CI: "1",
          CRUST_DOWNLOAD_BASE: `http://127.0.0.1:${server.port}`,
          ...(version === undefined ? {} : { CRUST_VERSION: version }),
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return { code, stdout, stderr, requests, dir, bytes, asset };
  } finally {
    server.stop(true);
  }
}

for (const args of [["crust-mongo"], ["crust-mongo", "--version", "latest"]]) {
  test(`legacy Mongo refuses latest before network access: ${args.join(" ")}`, async () => {
    const result = await install(args);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("latest has no Mongo edition");
    expect(result.stderr).toContain("--version <historical-tag>");
    expect(result.stderr).toContain("LOADED-ROLLOUT.md");
    expect(result.requests).toEqual([]);
    expect(await Bun.file(join(result.dir, "bin", "crust")).exists()).toBe(false);
  });
}

for (const selection of ["flag", "environment"]) {
  test(`historical Mongo remains checksum-verified via ${selection}`, async () => {
    const result = await install(
      selection === "flag" ? ["crust-mongo", "--version", "v0.3.3"] : ["crust-mongo"],
      selection === "environment" ? "v0.3.3" : undefined,
    );
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("v0.3.3");
    expect(result.stdout).toContain("Checksum verified");
    expect(result.requests).toEqual(["/SHA256SUMS", `/${result.asset}`]);
    expect(new Uint8Array(await readFile(join(result.dir, "bin", "crust")))).toEqual(
      new Uint8Array(result.bytes),
    );
  });
}

test("core latest remains installable without Mongo assets", async () => {
  const result = await install(["crust"]);
  expect(result.code).toBe(0);
  expect(result.asset).not.toContain("mongo");
  expect(result.requests).toEqual(["/SHA256SUMS", `/${result.asset}`]);
  expect(result.stdout).toContain("Checksum verified");
});
