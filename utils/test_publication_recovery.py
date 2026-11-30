"""Regression tests for runtime-free recovery archive verification."""

import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location(
    "recovery", Path(__file__).with_name("verify-publication-recovery.py")
)
recovery = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(recovery)


class RecoveryTests(unittest.TestCase):
    def test_native_rejects_changed_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "native.tgz"
            archive.write_bytes(b"not the original archive")
            with self.assertRaisesRegex(ValueError, "original verified artifact"):
                recovery.verify("native", archive)

    def test_site_requires_exact_identity_inventory_contents_and_safe_paths(self):
        manifest = {
            "name": "@crust/site",
            "version": "0.4.2",
            "bin": {"crust-site": "./src/cli.ts"},
            "crust": {"siteAdapter": 1},
            "dependencies": {"markdown-it": "^14", "yaml": "^2"},
        }
        original = {
            "package.json": json.dumps(manifest).encode(),
            "src/cli.ts": b"export {};\n",
            "LICENSE": b"MIT\n",
            "README.md": b"site\n",
        }
        variants = [
            ({}, None),
            ({"src/cli.ts": b"changed"}, "differs from source"),
            ({"extra": b"surprise"}, "inventory differs"),
            ({"../escape": b"unsafe"}, "unsafe package member"),
            ({"package.json": b'{"name":"other","version":"0.4.2"}'}, "package identity"),
            ({"src/cli.ts": None}, "inventory differs"),
        ]
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source"
            for name, data in original.items():
                target = source / "packages/site" / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
            tracked = "\0".join("packages/site/" + name for name in original) + "\0"

            def git(args, **kwargs):
                if "rev-parse" in args:
                    return recovery.COMMIT + "\n"
                if "status" in args:
                    return ""
                if "ls-files" in args:
                    return tracked
                self.fail("unexpected subprocess")

            for changes, error in variants:
                files = {**original, **changes}
                archive = Path(directory) / "site.tgz"
                with tarfile.open(archive, "w:gz") as package:
                    for name, data in files.items():
                        if data is None:
                            continue
                        member = tarfile.TarInfo("package/" + name)
                        member.size = len(data)
                        package.addfile(member, io.BytesIO(data))
                with patch.object(recovery.subprocess, "check_output", side_effect=git):
                    if error:
                        with self.assertRaisesRegex(ValueError, error):
                            recovery.verify("site", archive, source)
                    else:
                        recovery.verify("site", archive, source)


if __name__ == "__main__":
    unittest.main()
