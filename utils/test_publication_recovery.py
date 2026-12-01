"""Regression tests for runtime-free recovery archive verification."""

from contextlib import contextmanager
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
    @contextmanager
    def source(self, extra=None, head=None, dirty=""):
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
            "src/build.ts": b'const hint = "from @crust/site";\n',
            "src/index.ts": b"// @crust/site\nexport {};\n",
            "LICENSE": b"MIT\n",
            "README.md": b"import from @crust/site\n",
            "docs/USAGE.md": b"bunx @crust/site build\n",
            **(extra or {}),
        }
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source"
            for name, data in original.items():
                target = source / "packages/site" / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
            (source / "packages/site/src/cli.ts").chmod(0o755)
            tracked = "\0".join("packages/site/" + name for name in original) + "\0"

            def git(args, **kwargs):
                if "rev-parse" in args:
                    return (head or recovery.COMMIT) + "\n"
                if "status" in args:
                    return dirty
                if "ls-files" in args:
                    return tracked
                self.fail("unexpected subprocess")

            with patch.object(recovery.subprocess, "check_output", side_effect=git):
                yield source, original, Path(directory)

    def pack(self, archive, files):
        with tarfile.open(archive, "w:gz") as package:
            for name, data in files.items():
                if data is None:
                    continue
                member = tarfile.TarInfo("package/" + name)
                member.size = len(data)
                package.addfile(member, io.BytesIO(data))

    def test_native_rejects_changed_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "native.tgz"
            archive.write_bytes(b"not the original archive")
            with self.assertRaisesRegex(ValueError, "original verified artifact"):
                recovery.verify("native", archive)

    def test_site_requires_exact_identity_inventory_contents_and_safe_paths(self):
        with self.source() as (source, original, directory):
            corrected = {
                name: data.replace(b"@crust/site", b"@lariocpt/crust-site")
                for name, data in original.items()
            }
            changed_manifest = json.loads(corrected["package.json"])
            changed_manifest["dependencies"]["yaml"] = "^3"
            variants = [
                ({}, None),
                ({"src/cli.ts": b"changed"}, "differs from source"),
                ({"README.md": original["README.md"]}, "differs from source"),
                ({"extra": b"surprise"}, "inventory differs"),
                ({"../escape": b"unsafe"}, "unsafe package member"),
                ({"src/.env.local": b"not a secret"}, "environment files"),
                ({"package.json": original["package.json"]}, "package identity"),
                ({"package.json": json.dumps(changed_manifest).encode()}, "manifest differs"),
                ({"src/cli.ts": None}, "inventory differs"),
            ]
            for changes, error in variants:
                with self.subTest(changes=list(changes)):
                    archive = directory / "site.tgz"
                    self.pack(archive, {**corrected, **changes})
                    if error:
                        with self.assertRaisesRegex(ValueError, error):
                            recovery.verify("site", archive, source)
                    else:
                        recovery.verify("site", archive, source)
            normalized = json.loads(corrected["package.json"])
            normalized["bin"]["crust-site"] = "src/cli.ts"
            self.pack(archive, {**corrected, "package.json": json.dumps(normalized).encode()})
            recovery.verify("site", archive, source)

    def test_preparation_changes_only_reviewed_references_and_preserves_source(self):
        with self.source() as (source, original, directory):
            destination = directory / "staging"
            recovery.prepare_site(source, destination)
            for name, data in original.items():
                self.assertEqual((source / "packages/site" / name).read_bytes(), data)
                self.assertEqual(
                    (destination / name).read_bytes(),
                    data.replace(b"@crust/site", b"@lariocpt/crust-site"),
                )
            self.assertEqual((destination / "src/cli.ts").stat().st_mode & 0o777, 0o755)
            with self.assertRaises(FileExistsError):
                recovery.prepare_site(source, destination)
            with self.assertRaisesRegex(ValueError, "separate"):
                recovery.prepare_site(source, source / "staging")

    def test_wrong_or_dirty_release_source_is_rejected(self):
        for changes, error in [
            ({"head": "b" * 40}, "tested release commit"),
            ({"dirty": " M packages/site/src/cli.ts\n"}, "checkout is modified"),
        ]:
            with self.source(**changes) as (source, _, directory):
                with self.assertRaisesRegex(ValueError, error):
                    recovery.prepare_site(source, directory / "staging")
                self.assertFalse((directory / "staging").exists())

    def test_unreviewed_namespace_reference_is_not_silently_rewritten(self):
        with self.source({"src/other.ts": b'import "@crust/site";'}) as (source, _, directory):
            with self.assertRaisesRegex(ValueError, "unreviewed"):
                recovery.prepare_site(source, directory / "staging")
            self.assertFalse((directory / "staging").exists())

    def test_symlinked_source_is_rejected(self):
        with self.source() as (source, _, directory):
            target = source / "packages/site/src/cli.ts"
            target.unlink()
            target.symlink_to(source / "packages/site/src/index.ts")
            with self.assertRaisesRegex(ValueError, "unsafe site source"):
                recovery.prepare_site(source, directory / "staging")


if __name__ == "__main__":
    unittest.main()
