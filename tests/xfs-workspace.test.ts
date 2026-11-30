import { describe, expect, test } from "bun:test";
import { lstat } from "node:fs/promises";
import {
  configuration,
  main,
  validateDirectories,
  validateMount,
  workspace,
} from "../utils/xfs-workspace";

const validMount = {
  target: workspace.mount,
  fstype: "xfs",
  uuid: workspace.uuid,
  options: "rw,relatime,noquota",
};

describe("XFS workspace configuration", () => {
  test("accepts expected mount at the free-space boundary without requiring quotas", () => {
    expect(() => validateMount(validMount, workspace.minimumFreeBytes)).not.toThrow();
  });

  for (const patch of [
    { target: "/" },
    { fstype: "ext4" },
    { uuid: "another-device" },
    { options: "ro" },
    { options: "rw,ro" },
    { options: "rw,noexec" },
  ]) {
    test(`rejects unsafe mount ${JSON.stringify(patch)}`, () => {
      expect(() =>
        validateMount({ ...validMount, ...patch }, workspace.minimumFreeBytes),
      ).toThrow();
    });
  }

  test("rejects inadequate free space", () => {
    expect(() => validateMount(validMount, workspace.minimumFreeBytes - 1n)).toThrow("30 GiB");
  });

  test("routes caches and temporary paths to XFS without changing process environment", () => {
    const before = { ...process.env };
    const config = configuration("run-01");
    for (const path of Object.values(config.environment)) {
      expect(path.startsWith(`${workspace.root}/`)).toBe(true);
    }
    expect(config.environment.TMPDIR).toBe(`${workspace.root}/tmp/run-01`);
    expect(config.environment.BUN_WEBKIT_PATH).toEndWith(workspace.webkitCommit);
    expect(process.env).toEqual(before);
  });

  for (const id of ["", "..", "../escape", "/absolute", "a/b", "a b", "a\nb", "a".repeat(65)]) {
    test(`rejects invalid run ID ${JSON.stringify(id)}`, () => {
      expect(() => configuration(id)).toThrow();
    });
  }

  test("allows a missing descendant without creating it", async () => {
    const info = await lstat(import.meta.dir);
    const path = `${import.meta.dir}/xfs-workspace-absent-test-directory`;
    await expect(validateDirectories(import.meta.dir, [path], info.dev)).resolves.toBeUndefined();
    await expect(lstat(path)).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("rejects escaping paths", async () => {
    const info = await lstat(import.meta.dir);
    await expect(validateDirectories(import.meta.dir, ["/"], info.dev)).rejects.toThrow("escapes");
  });

  test("rejects regular files as workspace directories", async () => {
    const info = await lstat(import.meta.dir);
    await expect(
      validateDirectories(import.meta.dir, [import.meta.path], info.dev),
    ).rejects.toThrow("unsafe");
  });

  test("rejects a mismatched filesystem device", async () => {
    await expect(validateDirectories(import.meta.dir, [], -1)).rejects.toThrow("unsafe");
  });

  for (const args of [[], ["setup"], ["env"], ["check", "extra"], ["env", "run", "extra"]]) {
    test(`rejects CLI arguments ${JSON.stringify(args)}`, async () => {
      await expect(main(args)).rejects.toThrow("usage:");
    });
  }
});
