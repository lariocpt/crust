# Loaded rollout and Mongo edition retirement

Status: repository preparation only. Loaded is the intended batteries-included
successor to the separate Mongo edition. This document is not publication,
website, legal, or source-provision approval.

## Release policy

Future public releases build compiled core and loaded archives, not separate
Mongo binaries or Mongo npm launchers. The LAN pipeline already builds core,
native and loaded without a separate Mongo edition.

Keep historical Mongo tags, release assets, npm versions, installer variant
support and the legacy source entry point intact. Never unpublish existing
packages or overwrite release assets. In particular, do not move or rebuild
`v0.4.2`. Select a new version for the rollout.

Existing core Mongo redirects remain unchanged until the replacement is
publicly verified. This avoids recommending a package that cannot yet install.

The legacy `install.sh crust-mongo` route requires an explicit historical tag
through `--version <historical-tag>` or `CRUST_VERSION`. Unversioned and
`--version latest` Mongo requests fail before downloading, with migration
guidance; they never silently install loaded. Pinned releases must actually
contain the Mongo asset and its checksum. Core installs still default to latest.

## Prerequisites

Before creating a new release tag:

- Select and commit a new release version; align version-dependent tests and
  manifests as required. No version is selected by this preparation.
- Obtain a reviewed website commit documenting native and loaded editions.
  Website work is separate and is not authorized by this checklist.
- Obtain reviewed Bun 1.4.4 license texts and source-provision materials with
  exact hashes and reviewer identity. Automated collection is not approval.
- Configure `CRUST_WEBSITE_COMMIT`, `CRUST_BUN_REDISTRIBUTION_REPO` and
  `CRUST_BUN_REDISTRIBUTION_COMMIT` in repository Actions variables.
- Ensure release credentials can publish the intended packages. Respect any
  registry staging and human approval requirements; never bypass them.
- Run CI on the exact proposed release commit. Preserve the readiness gate.

## Publication order

1. Pass website build, both example gates, link checks and redistribution
   validation. A skipped gate is not a pass.
2. Build and test loaded on Linux/macOS, x64/arm64, using pinned Bun 1.4.4.
3. Publish the exact platform archives and checksums before npm launchers.
4. Ensure the compatible `@lariocpt/crust-site` dependency is public, then
   publish the edition launchers through the authorized release workflow.
5. Independently install `@lariocpt/crust-loaded` from the public registry in
   clean platform environments. Verify checksums, version/build identity,
   Mongo driver availability, site build/dev behavior, restart and shutdown.
6. Only after successful public verification, change core Mongo diagnostics
   and installation guidance to recommend `@lariocpt/crust-loaded`.
7. With explicit registry authorization, deprecate `@lariocpt/crust-mongo`
   with a migration message naming the verified loaded version. Do not
   unpublish it. Treat npm and GitHub registry behavior separately.

Both packages expose the `crust` command. Test migration without assuming
global installation can overwrite another edition's executable; document
removing the old global package before installing loaded where necessary.

## Failure handling

If loaded is not installable or a readiness gate fails, stop promotion and
deprecation. Keep historical Mongo installations and downloads available.
Do not repair a failed release by replacing immutable artifacts; investigate
and release a new version when artifact bytes must change.

## Source of truth

- [Public release workflow](../.github/workflows/release.yml)
- [Readiness validator](../utils/release-readiness.ts)
- [LAN pipeline](../Jenkinsfile)
- [Loaded package guide](../packages/crust-loaded/README.md)
- [Internal publishing reference](INTERNAL.md)
