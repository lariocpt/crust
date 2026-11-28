import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { downloadVerified, readPkg, resolveArtifact } from "./install.mjs";

export async function installLoaded() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const pkg = readPkg();
  const artifact = await resolveArtifact(pkg);
  mkdirSync(path.join(root, "versions"), { recursive: true });
  const stage = mkdtempSync(path.join(root, "versions/.install-"));
  const archive = path.join(stage, "archive.tar.gz");
  const unpack = path.join(stage, "tree");
  const active = path.join(root, `.current-${process.pid}`);
  try {
    await downloadVerified(artifact.url, archive, artifact.sha256);
    const names = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).trim().split("\n");
    for (const name of names) {
      if (name.startsWith("/") || name.includes("\\") || name.split("/").includes("..")) {
        throw new Error(`unsafe archive member: ${name}`);
      }
    }
    const types = execFileSync("tar", ["-tvzf", archive], { encoding: "utf8" }).trim().split("\n");
    if (types.some((line) => !["-", "d"].includes(line[0]))) {
      throw new Error("loaded archives must contain only files and directories (no links)");
    }
    mkdirSync(unpack);
    execFileSync("tar", ["-xzf", archive, "-C", unpack]);
    const inventory = JSON.parse(readFileSync(path.join(unpack, "versions.json"), "utf8"));
    if (!inventory.files || typeof inventory.files !== "object" || Array.isArray(inventory.files)) {
      throw new Error("loaded archive has no valid file inventory");
    }
    if (
      inventory.edition !== "loaded" ||
      inventory.platform !== `${process.platform}-${process.arch}` ||
      inventory.version !== artifact.version ||
      inventory.bun !== "1.4.4"
    ) {
      throw new Error("loaded archive version/platform/runtime does not match this package");
    }
    const seen = new Set();
    const verify = (dir) => {
      for (const name of readdirSync(dir)) {
        const file = path.join(dir, name);
        const info = lstatSync(file);
        if (info.isDirectory()) verify(file);
        else if (info.isFile()) {
          const key = path.relative(unpack, file).split(path.sep).join("/");
          if (key === "versions.json") continue;
          const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
          if (inventory.files[key] !== hash) throw new Error(`loaded integrity failure: ${key}`);
          seen.add(key);
        } else throw new Error(`unsupported extracted member: ${file}`);
      }
    };
    verify(unpack);
    if (Object.keys(inventory.files).some((key) => !seen.has(key))) {
      throw new Error("loaded inventory contains missing files");
    }
    for (const required of ["runtime/bun", "app/crust.js", "bin/crust"]) {
      if (!seen.has(required)) throw new Error(`missing loaded entry: ${required}`);
    }
    for (const executable of ["runtime/bun", "bin/crust"]) {
      if (!(lstatSync(path.join(unpack, executable)).mode & 0o111)) {
        throw new Error(`loaded entry is not executable: ${executable}`);
      }
    }
    const destination = path.join(root, "versions", `${pkg.version}-${artifact.sha256}`);
    if (existsSync(destination))
      throw new Error("immutable version already installed; reinstall the package cleanly");
    renameSync(unpack, destination);
    symlinkSync(path.relative(root, destination), active, "dir");
    renameSync(active, path.join(root, "current"));
  } finally {
    rmSync(active, { force: true });
    rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  installLoaded().catch((error) => {
    console.error(`[crust-loaded] installation failed: ${error.message}`);
    process.exitCode = 1;
  });
}
