# crust loaded

A self-contained crust directory for Linux or macOS: private Bun 1.4.4, the
native CLI, `@lariocpt/crust-site`, MongoDB's driver and their runtime dependencies.
MongoDB itself is not included.

Keep the complete directory together. Run `./bin/crust --version`, or link
`bin/crust` into your own executable directory. No Bun, Node or npm is needed
to run this archive. Do not put `runtime/` on PATH. Choose only one global
provider of the `crust` command.

`crust site build /path/to/site.config.ts` selects an installed compatible
project package first, relative to the config's owning package/workspace.
A declared but missing, broken or incompatible project dependency fails;
it never silently falls back. Without a project selection, loaded uses its
private site package. Install and pin `@lariocpt/crust-site` locally for editor types
and reproducible CI. User config/fixture imports remain project-owned;
loaded does not expose its private Mongo driver as a project dependency.

Runtime commands never install packages. The private runtime is also used
for site dev-worker restarts and MCP child commands. This is not a sandbox:
project code can execute and make network requests.

`versions.json` inventories versions and SHA-256 file hashes. Verify the
release archive against its published SHA256SUMS before extracting. Install
upgrades into a new versioned directory, verify it, then switch your symlink;
never overlay a running installation. Updating crust loaded also updates its
private runtime and dependency tree; a global Bun update does not patch it.
Retain package license files when redistributing.

## npm installation

The npm wrapper requires Node >= 18, npm and system tar during installation.
Postinstall downloads the matching platform archive, verifies its published
checksum and complete inventory, then switches an immutable version directory.
If install scripts were disabled, run `node lib/loaded-install.mjs` from the
installed package directory explicitly, or use the direct archive instead.
The launcher reports a missing installation; it never downloads at runtime.

## Release and security

The private runtime and dependency versions are part of this edition's
security maintenance responsibility. Upgrade the whole verified edition to
patch them. A local test build is not authorization to redistribute Bun.
Publication requires reviewed notices, license texts and applicable
source/relink provisions for the exact runtime, plus an approved website
commit passing the cross-repository gates. See the repository's
`docs/INTERNAL.md` for required inputs and evidence.

The [loaded rollout and Mongo retirement checklist](https://github.com/lariocpt/crust/blob/main/docs/LOADED-ROLLOUT.md)
tracks the new-version launch sequence. Future releases replace the separate
Mongo edition with loaded; historical Mongo artifacts remain supported.
Registry deprecation waits until loaded is publicly installed and verified.

The [Bun 1.4.4 license collection](https://github.com/lariocpt/crust/blob/release/0.4.2/packages/crust-loaded/redistribution/bun-1.4.4/README.md)
contains upstream texts and draft source/relink guidance. It is incomplete,
has no review approval, and must not be used to claim publication readiness.
