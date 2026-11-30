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
NATIVE_INTEGRITY = (
    "sha512-PE3bFkTzwPn9uSU6DdK7dz+Sc4T9i5FNJMHqgWrUv0K3MVMme83XxjoGfNtpi+u"
    "ZT089ntVTOOMw0VD4eSKheQ=="
)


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
    expected_name = "@lariocpt/crust-bun" if kind == "native" else "@crust/site"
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
        expected = {
            name[len(prefix):]
            for name in tracked
            if name.startswith(prefix)
            and (
                name[len(prefix):] in {"package.json", "LICENSE", "README.md"}
                or name[len(prefix):].startswith(("src/", "docs/"))
            )
        }
        if set(files) != expected:
            raise ValueError("site archive file inventory differs from tested source")
        for name, data in files.items():
            original = (source / "packages/site" / name).read_bytes()
            if name == "package.json":
                # npm normalizes a leading ./ in bin targets when packing.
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
    if len(sys.argv) not in (3, 4):
        raise SystemExit("usage: verify-publication-recovery.py native|site ARCHIVE [SOURCE]")
    verify(*sys.argv[1:])
