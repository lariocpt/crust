# crust — editions and internal channels

Public installs come from GitHub Releases and npmjs.org; see the
[README](../README.md). The parallel LAN plane uses apps.in.drlario.org and
npm.in.drlario.org and is reachable only on the home network.

## Choose one command provider

All editions expose `crust`; choose one global provider.

| Edition | Runtime and dependencies |
|---|---|
| `@lariocpt/crust` | Standalone compiled core, embedding Bun. Not Node-native. |
| `@lariocpt/crust-mongo` | Legacy compiled core plus statically bundled MongoDB driver. |
| `@lariocpt/crust-bun` | Bun-native CLI; requires user Bun >= 1.4. Optional project peers are `@lariocpt/crust-site` and `mongodb`. |
| `@lariocpt/crust-loaded` | Self-contained directory with private pinned Bun 1.4.4, native CLI, site, MongoDB driver and their runtime dependency trees. |

Loaded includes a driver, not a MongoDB database. Its direct archive needs no
system Node/npm/Bun; its npm wrapper needs Node/npm at installation only.
Compiled core and mongo retain the site redirect. Native and loaded execute
site builds and dev servers. All share the CLI, MCP tools and embedded skills.

## LAN core installation

```bash
curl -fsSL https://apps.in.drlario.org/install.sh | bash -s -- crust
npm i -g crust --registry https://npm.in.drlario.org
```

Both resolve the same compiled core binary and verify the same SHA-256.
The generic executable installer is not the loaded directory-archive route.

## Two planes, shared download verification

`npm/lib/install.mjs` resolves artifacts from the plane stamped into
`package.json` as `crust.source`; `CRUST_SOURCE` overrides it.

| Plane | Source | Core package | Resolution |
|---|---|---|---|
| Public | `github` | `@lariocpt/crust` | GitHub release asset and `SHA256SUMS` |
| LAN | `apps` | `crust` | `apps.in.drlario.org/index.tsv` |

The in-repo core launcher keeps LAN defaults. Public publishing stamps its
staging copy, not the template. Useful install-time overrides include
`CRUST_APPS_URL` and `CRUST_GITHUB_REPO`.

Loaded uses the same verified download primitive but a separate archive
installer. LAN loaded requires an exact `crust-loaded` platform archive row
for the matching artifact version and checksum; it never selects `/latest`
or retries another edition. The LAN publisher must support this archive
contract. That external publisher is not part of this repository.

## Versioning and provenance

LAN versions the same build differently:

- artifact plane: `<base>+<shortsha>`;
- npm plane: `<base>-ci.<build>.<sha>`.

Semver ignores build metadata after `+`; the shared SHA ties the two planes
together. Public tags use the same release version across both planes.
Keep the root package version aligned with the release tag. The root
`gitCommit` defaults to `dev` until stamped for a release.

## Core install manifest

The legacy core launcher records `source`, binary `version`, requesting
`packageVersion`, cached `bin`, `sha256` and `from` in
`install-manifest.json`. Missing or invalid manifests, vanished binaries,
source changes and package-version changes cause re-resolution and
verification. Older manifests without `packageVersion` are accepted on a
matching core version, then rewritten with current metadata.

This legacy core cache behavior is not loaded's runtime behavior.

## Bun-native package

`bun run build:bun` bundles `src/index-bun.ts` as Bun-targeted ESM, not a
compiled executable, and stages `out/crust-bun`. Publish that staged package,
not the workspace template. It contains the executable, manifest, README,
license and skills; skills are also embedded.

It has no downloader or postinstall hook. Its optional peers remain
project-owned. Native Mongo resolves an installed driver; user fixtures and
config resolve imports through ordinary Bun. Launcher artifact-source
overrides do not select native packages.

`tests/bun-distribution.test.ts` builds, packs, installs offline and invokes
the installed package, including MCP self-spawn and transitive user imports.

## Loaded package and upgrades

`bun run build:loaded` requires Bun 1.4.4 and stages `out/crust-loaded`.
The builder copies the private runtime and complete required dependency
closures, bundles `src/index-loaded.ts`, preserves licenses, and generates
`versions.json` with versions, provenance and per-file SHA-256 hashes.

Keep the directory together. `bin/crust` invokes its private runtime, never
a PATH Bun. Managed MCP children and site dev restarts retain that runtime.
Do not put `runtime/` on PATH. Private dependencies are not general user
imports and do not become global node_modules.

For a direct archive, verify the published archive checksum before extraction.
Install a new immutable version, verify its inventory, then switch the
launcher symlink. Never overlay a running installation. Runtime commands do
not fetch or install packages.

The npm wrapper is staged by `packages/crust-loaded/stage-npm.ts`. Node/npm
and system tar are installation prerequisites. Postinstall verifies the
archive checksum, rejects unsafe archive members, verifies the complete file
inventory, and atomically switches `current`. If scripts were disabled, run
the installed package's `node lib/loaded-install.mjs` explicitly or use the
direct archive. The launcher fails actionably when installation is missing;
it does not repair itself by downloading at runtime.

Updating global Bun does not patch loaded's private runtime. Ship a newly
reviewed and verified loaded release for runtime/dependency security updates.

## Site selection and module identity

`src/siteRuntime.ts` selects relative to the real config's owning
package/workspace, including hoisted installations, not shell/MCP startup cwd.

1. A compatible installed project site wins.
2. Declared missing, broken or incompatible project site fails; no fallback.
3. Only loaded may use its private site when there is no project selection.

Compatibility includes package name/version, adapter contract and Bun engine.
Config, layouts and engine must use one canonical package instance, retaining
the private HTML brand and `BuildError instanceof`. An isolated worker gets a
narrow API bridge, not private whole-tree resolution. Runtime resolver plugin
onResolve hooks did not execute in Bun 1.4.4; do not depend on them.

Pin `@lariocpt/crust-site` locally for editor types and reproducible CI even when loaded
fallback works. Browser assets use their separate Bun.build resolution path.
User project imports remain project-owned; loaded Mongo injection is builtin-only.

## Publication ordering and readiness

For runtime-bearing editions, both public and LAN pipelines require:

1. Successful tests and artifact checks.
2. Approved website commit and Bun redistribution materials.
3. Published binary/loaded archive before its npm wrapper.
4. Published compatible `@lariocpt/crust-site` before dependent editions.

Public Bun-native publication is independent: `identity` → `test` → `bun-package` →
`bun-npm` → `bun-mirror`. It does not distribute Bun and does not depend on
the website/runtime-material readiness job, loaded builds, or a binary release.
The optional project site peer is not auto-installed or published by this chain.
LAN publication behavior is unchanged.

`identity` requires an existing `refs/tags/v...` tag, including on manual dispatch.
It resolves that tag once; tests and Bun-native packaging check out the same
immutable commit. A similarly named branch cannot stand in for a release tag.

`bun-package` validates the tag/version, stamps the source commit, builds and
packs once, and runs the consumer tests against that exact tarball using
`CRUST_BUN_TEST_TARBALL`. Required third-party notices still apply to any
incorporated code. The npm and mirror jobs consume the verified archive.
Retries accept existing versions only on matching name, version, source commit
and SHA-512 archive integrity; lookup errors other than explicit E404 fail.
Each registry serializes Bun-native publication across versions. New versions
are first published under `release-<version>`; `latest` (stable) or `next`
(prerelease) advances only when the candidate has higher SemVer precedence.
Both publication jobs use `queue: max` with `cancel-in-progress: false`:
up to 100 pending jobs can wait per registry without replacing earlier pending
jobs; arrivals beyond that capacity are canceled by GitHub. Queue arrival order
is not version order, so the SemVer promotion check remains required.
Older versions can be published without moving a channel backward. Retries
also attempt any unfinished promotion after verifying existing package bytes.
This lock coordinates this workflow, not independent external publishers.
The mirror can be retried
separately after npmjs succeeds. Check individual job outcomes: Bun-native
availability neither implies loaded/compiled availability nor approves runtime
redistribution.

`utils/release-readiness.ts` requires a clean website checkout at the exact
approved full SHA, edition documentation, and successful website build,
crust examples, site examples and link checks. An exit-zero `SKIPPED` fails.

Public repository variables are `CRUST_WEBSITE_COMMIT`,
`CRUST_BUN_REDISTRIBUTION_REPO` and `CRUST_BUN_REDISTRIBUTION_COMMIT`.
The materials repository contains `materials/`. LAN requires
`CRUST_WEBSITE_DIR`, `CRUST_WEBSITE_COMMIT` and
`CRUST_BUN_REDISTRIBUTION_DIR`. Both require an executable grammar-check binary.

The materials directory must include `review.json` identifying Bun 1.4.4,
a nonempty `reviewedBy`, `sourceProvision` and SHA-256 `files` map.
`LICENSE.md`, `SOURCE-PROVISION.md`, and license texts under `LICENSES/` are
mandatory. Every regular file except review.json must match the reviewed
inventory; missing files and symlinks fail. Preserve the exact runtime's Bun
and bundled-component notices and satisfy applicable source/relink obligations.
The gate checks evidence structure and integrity, not legal sufficiency.
Synthetic test fixtures are not redistribution approval.

The public runtime-bearing chain builds Linux/macOS x64/arm64 archives on native
runners, uploads binary/archive assets with checksums, then publishes wrappers.
LAN currently builds linux-x64 and verifies the exact published archive row
and downloaded checksum before releasing its wrapper.

Missing website updates, approved commits, legal materials or external
publisher support block the runtime-bearing release chain. Its gates remain
required; independent Bun-native success does not bypass or satisfy them.
Jenkins shell blocks are Groovy triple-single-quoted: escape backslashes and
validate the decoded shell. Sibling containers accessing LAN npm need
`--add-host npm.in.drlario.org:host-gateway`.

## Runtime-free v0.4.2 recovery: stage, approve, verify

The one-off [recovery workflow](../.github/workflows/recover-v0.4.2.yml) uses
staged publication on **npmjs.org only**, for `@lariocpt/crust-bun@0.4.2` and
`@lariocpt/crust-site@0.4.2`. GitHub Packages still receives the original native
artifact. This recovery cannot publish compiled/loaded artifacts or their
launchers, move the immutable `v0.4.2` Git tag, or approve redistribution materials.

Site recovery copies the clean, pinned release source without modifying it.
The only allowed content change is the literal package-name replacement from
`@crust/site` to `@lariocpt/crust-site` in the manifest, README, reference,
`src/build.ts` and `src/index.ts`. Every other published byte and the file
inventory must match the pinned source (apart from npm's manifest bin-path
normalization). The new archive is `lariocpt-crust-site-0.4.2.tgz`; old recovery
artifacts with the incorrect identity must not be approved or reused for site.

**Native artifact compatibility limit:** the original native 0.4.2 archive
retains its pinned bytes, including the old site peer name and resolver.
Correcting site publication does not retrofit that archive's site integration.
Use the standalone corrected site CLI for this recovery. Current source uses
the corrected name; a future native artifact requires its own tested release.

The npm token owner must have publish/create access to both packages in `@lariocpt`.
Under the token's **Packages and scopes**, grant write/stage access covering
the relevant scopes; organization-management permissions do not grant package
publication rights. A **Read and write (stage only)** token is appropriate:
do not enable bypass-2FA merely to make automation publish directly. Supply it
through the existing GitHub `NPM_TOKEN` secret, never through logs or PR text.
The npm recovery jobs pin Node 24.15.0 and npm 12.2.3.

1. **Stage.** Push the recovery branch, or manually run the recovery workflow
   with `phase=stage` and `package=both`, `native`, or `site`. Leave `staging_run`
   empty. Recovery rechecks the original tested native artifact and packs site
   from the namespace-only copy of the exact original release commit. It uploads the verified tarballs as
   `recovery-verified-packages`, then submits each selected npm package using
   `npm stage publish` with `--ignore-scripts`, public access and the stage's
   fixed npm tag `release-0.4.2`. Record this workflow run ID.
2. **Review.** A successful stage job means **awaiting maintainer approval, not
   published**. Its summary records the package, version, tag, stage ID, npm
   SHA-1 SHASUM and SHA-512 archive integrity. Recovery downloads the pending
   stage and verifies SHA-512 before reporting it as ready. In npmjs.com's
   **Staged Packages** tab, compare the identity, tag and SHASUM and inspect the
   staged contents against the verified artifact and SHA-512. Wait for npm's
   validation to finish.
3. **Approve on npm.** A maintainer reviews and approves each intended package
   in npmjs.com, completing their own 2FA challenge. CI never runs an approval
   or rejection command and never requests, stores or bypasses the maintainer's
   OTP. Approval makes the version public under its staged `release-0.4.2` tag;
   staging alone does not make version 0.4.2 publicly installable.
4. **Verify and promote.** Manually run the recovery workflow with
   `phase=verify-approved`, the appropriate `package` selection, and
   `staging_run=<the completed staging run ID>`. It downloads that run's exact
   tarballs, **does not repack**, and repeats the archive/source checks. It
   requires matching public registry identity, native source commit or site
   adapter contract, SHA-512 metadata, and a matching tarball downloaded
   **without authentication**. Only then, with the expected release tag present,
   can it advance `latest`; higher/equal versions are preserved. A promotion is
   read back before success is reported. This dispatch verifies publication;
   it is not a substitute for npm approval.

GitHub requires a `workflow_dispatch` workflow to be present on the default
branch before offering manual runs. If this recovery workflow has not yet
landed on `main`, its branch push can stage packages, but the manual verification
dispatch must wait until the workflow is available on the default branch.
Do not merge or move release tags merely to bypass that requirement.

Retries inspect existing stages first and reuse only a matching version, tag,
SHASUM and downloaded SHA-512. A validating stage is polled briefly, then fails
with instructions to retry later. Conflicts, duplicate/unknown stage records,
unavailable or expired artifacts, permission errors, missing approval and public
byte mismatches fail closed; recovery never silently replaces/rejects a stage
or falls back to direct publication. An uncertain upload must be inspected
before rerunning. An already public exact version is verified rather than
restaged, and recovery never promotes `latest` in stage mode.

Packages can be approved and verified independently. npm may create a public
`0.0.0-stage` placeholder on first staging; that is not a published 0.4.2
release. See npm's [staged publishing documentation](https://docs.npmjs.com/staged-publishing/).
The existing runtime-bearing readiness gates remain mandatory and unsatisfied
by staged or approved runtime-free packages.
