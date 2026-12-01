"""Fail-closed archive checks for the one-off v0.4.2 runtime-free recovery."""

import base64
import hashlib
import json
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tarfile

VERSION = "0.4.2"
COMMIT = "e162bdd919d3f231775381f9696450bb7fb9020b"
SITE_NAME = "@lariocpt/crust-site"
OLD_SITE_NAME = "@crust/site"
SITE_RENAMES = {"package.json", "README.md", "docs/USAGE.md", "src/build.ts", "src/index.ts"}
NATIVE_INTEGRITY = (
    "sha512-PE3bFkTzwPn9uSU6DdK7dz+Sc4T9i5FNJMHqgWrUv0K3MVMme83XxjoGfNtpi+u"
    "ZT089ntVTOOMw0VD4eSKheQ=="
)


def site_source(source):
    source = Path(source).resolve()
    head = subprocess.check_output(
        ["git", "-C", str(source), "rev-parse", "HEAD"], text=True
    ).strip()
    if head != COMMIT:
        raise ValueError("site source is not the tested release commit")
    dirty = subprocess.check_output(
        ["git", "-C", str(source), "status", "--porcelain", "--untracked-files=no"],
        text=True,
    )
    if dirty:
        raise ValueError("site source checkout is modified")
    tracked = subprocess.check_output(
        ["git", "-C", str(source), "ls-files", "-z", "packages/site"], text=True
    ).split("\0")
    prefix = "packages/site/"
    files = {}
    root = source / "packages/site"
    for tracked_name in tracked:
        if not tracked_name.startswith(prefix):
            continue
        name = tracked_name[len(prefix):]
        if not (name in {"package.json", "LICENSE", "README.md"} or name.startswith(("src/", "docs/"))):
            continue
        path = PurePosixPath(name)
        target = root / name
        if (
            path.is_absolute()
            or ".." in path.parts
            or ".env.local" in path.parts
            or target.is_symlink()
            or not target.resolve().is_relative_to(root.resolve())
            or not target.is_file()
        ):
            raise ValueError("unsafe site source member")
        data = target.read_bytes()
        if name in SITE_RENAMES:
            data = data.replace(OLD_SITE_NAME.encode(), SITE_NAME.encode())
        elif OLD_SITE_NAME.encode() in data:
            raise ValueError(f"unreviewed site namespace reference: {name}")
        files[name] = data
    manifest = json.loads(files["package.json"])
    if manifest.get("name") != SITE_NAME or manifest.get("version") != VERSION:
        raise ValueError("unexpected source package identity")
    return source, files


def prepare_site(source, destination):
    source, files = site_source(source)
    destination = Path(destination).resolve()
    if destination.is_relative_to(source) or source.is_relative_to(destination):
        raise ValueError("site staging directory must be separate from release source")
    destination.mkdir(parents=True, exist_ok=False)
    for name, data in files.items():
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        target.chmod((source / "packages/site" / name).stat().st_mode & 0o777)
    print(f"Prepared {SITE_NAME}@{VERSION}: namespace-only copy of {COMMIT}")


def verify(kind, archive, source=None):
    archive = Path(archive)
    integrity = "sha512-" + base64.b64encode(
        hashlib.sha512(archive.read_bytes()).digest()
    ).decode()
    if kind == "native" and integrity != NATIVE_INTEGRITY:
        raise ValueError("native archive differs from the original verified artifact")
    if kind not in ("native", "site"):
        raise ValueError("expected native or site")
    with tarfile.open(archive, "r:gz") as package:
        files = {}
        for member in package.getmembers():
            path = PurePosixPath(member.name)
            if (
                path.is_absolute()
                or ".." in path.parts
                or not path.parts
                or path.parts[0] != "package"
                or member.issym()
                or member.islnk()
                or not (member.isdir() or member.isfile())
            ):
                raise ValueError("unsafe package member")
            if member.isdir():
                continue
            name = str(path.relative_to("package"))
            if ".env.local" in path.parts:
                raise ValueError("environment files are forbidden in recovery packages")
            if name in files:
                raise ValueError("duplicate package member")
            files[name] = package.extractfile(member).read()
    manifest = json.loads(files["package.json"])
    expected_name = "@lariocpt/crust-bun" if kind == "native" else SITE_NAME
    if manifest.get("name") != expected_name or manifest.get("version") != VERSION:
        raise ValueError("unexpected package identity")
    if kind == "native":
        if (
            manifest.get("gitCommit") != COMMIT
            or manifest.get("dependencies")
            or manifest.get("optionalDependencies")
            or manifest.get("scripts")
            or not {"dist/crust.js", "LICENSE", "README.md"} <= files.keys()
        ):
            raise ValueError("invalid runtime-free native package")
    else:
        _, expected = site_source(source)
        if set(files) != set(expected):
            raise ValueError("site archive file inventory differs from tested source")
        for name, data in files.items():
            original = expected[name]
            if name == "package.json":
                # Only npm's bin ./ normalization is allowed beyond the exact rename.
                original_json = json.loads(original)
                original_json["bin"] = {
                    key: value.removeprefix("./")
                    for key, value in original_json["bin"].items()
                }
                packed_json = json.loads(data)
                packed_json["bin"] = {
                    key: value.removeprefix("./")
                    for key, value in packed_json["bin"].items()
                }
                if packed_json != original_json:
                    raise ValueError("packed site manifest differs from tested source")
            elif data != original:
                raise ValueError(f"packed site file differs from source: {name}")
        if (
            manifest.get("crust", {}).get("siteAdapter") != 1
            or manifest.get("dependencies") != {"markdown-it": "^14", "yaml": "^2"}
        ):
            raise ValueError("invalid site adapter contract")
    print(f"Verified {expected_name}@{VERSION} {integrity}")


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "prepare-site":
        prepare_site(*sys.argv[2:])
    elif len(sys.argv) in (3, 4) and sys.argv[1] in ("native", "site"):
        verify(*sys.argv[1:])
    else:
        raise SystemExit(
            "usage: verify-publication-recovery.py native|site ARCHIVE [SOURCE] "
            "| prepare-site SOURCE DESTINATION"
        )
