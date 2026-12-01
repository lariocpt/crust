# crust — agent guide

The whole test stack — spec-driven mocks, generated fixtures, load gates, and
log tooling — baked into one Bun binary with zero dependencies, driven from an
interactive REPL or a `.crust` script runner. TypeScript, `bun:test`, Biome,
husky + lint-staged.

## Architecture (read these before touching the pipeline)

- `src/lexer.ts` → classifies each `|`-separated stage into a `StageKind`
  (`src/types.ts`). `src/parser.ts` builds sources (`buildSource`) and
  applies transforms (`applyStage`). New shell syntax = lexer kind + types
  union + both parser switches (the switches are exhaustive — tsc will tell
  you what you missed).
- `src/sources.ts` / `src/transforms.ts` / `src/sinks.ts` — pipeline
  primitives over `Pipeline` (`src/pipeline.ts`). Reuse `mergeAsync` for
  anything that fans in streams; reuse `pipelineStage()` for new stages.
- Builtins (`test-fixture`, `mock-server`, `verify-web-links`, `dotenv`…)
  live in `src/builtins.ts` + their own directories; they're dispatched
  before pipeline parsing in `src/runLine.ts`.
- `new Function` evaluation of user-typed lambdas is deliberate (the user's
  own terminal is the trust boundary) — don't "fix" it.

## Design rules (v0.2 — apply these to anything new)

1. **crust must never report a false pass.** A tool that exits 0 on failure is
   worse than a slow one. Errors propagate: a lambda that throws under
   `parallel` fails the line, a spawned shell stage's nonzero exit becomes the
   line's exit code (the `| head -3` early-exit exemption stays), an unknown
   fixture `output` key is an error not a silently-undefined matcher, and a
   matcher that throws is reported as `predicate threw`, not as a mismatch.
   `tests/honest-failure.test.ts` is the contract — every case there failed
   before, and its controls exist so a fix can't just make everything fail.
2. **The primary argument is positional, and one parser owns every CLI.**
   `parseFlags(argv, spec)` in `src/args.ts` gives all six tool builtins
   positionals, short flags, `--flag=value`, a value-swallow guard, uniform
   `--help` and uniform exit 2. Add a flag by extending that CLI's `SPEC`, never
   by hand-rolling a loop. Legacy long flags (`--target`, `--swagger`,
   `--config`) stay accepted forever, undocumented.
3. **Don't grow the grammar; give users the general mechanism.** Aliases expand
   at the head of every stage (single pass, no rescan), so users shorten what
   *they* repeat instead of the language carrying a shorthand for each keyword.
   A new stage keyword must not shadow a real binary — `lines` is free, `split`
   would have shadowed `/usr/bin/split`.

Corollary for docs: `crust --check '<line>'` parses without executing the
supplied stages; shell syntax validation may spawn `sh -n`. It does not prove
runtime dependencies or build success. `tests/docs-lint.test.ts` and the
website's CI use it to validate examples before users do.

## Hard constraints

- **The standalone artifact is a compiled Bun binary** (`bun build --compile`),
  and every clean crust distribution stays zero-dependency. USER files (fixtures,
  `init.ts`) are dynamically imported from disk, so their own imports resolve
  from their own location — but **a compiled binary cannot resolve bare npm
  specifiers from files outside the bundle** (measured 2026-11-12, Bun
  1.3.14/1.4.3/1.4.4-canary: a project-root shim doing `export * from
  "mongodb"` fails on the driver's own `bson` dep; runtime `NODE_PATH` fails;
  absolute-path imports fail the same way). The older G13 note here claimed
  third-party npm worked under the binary via a fixture's `import leftPad
  from "left-pad"` — that does not reproduce for packages with dependencies
  (a dep-free package may still resolve; do not rely on it). Consequence for
  compiled distributions: third-party npm needed at runtime must be
  **statically bundled at build time** — exactly what the mongo variant is. Keep the
  clean bundle clean, and never document a resolution behavior you
  haven't run through the binary.
- **Two binaries ship per platform**: the clean entry is `src/index.ts`; the
  mongo variant is `src/index-mongo.ts`, which statically imports the driver
  (a devDependency, ~+4 MB) and hands it to the builtin via `setBundledMongo`
  before the CLI runs. The clean binary must never reference `mongodb` —
  tsc/type-level only. The release workflow builds both and verifies the
  variant contract through real compiled binaries (clean → redirect message,
  mongo → real driver); that `/$bunfs` code path exists ONLY in a binary —
  `import.meta.url` lies in compiled mode (reports the source path), the
  reliable compiled-detection signal is `process.argv[1]` containing
  `$bunfs`.
- **Bun-native is a separate distribution, not a third binary.**
  `@lariocpt/crust-bun` (`packages/crust-bun`) bundles `src/index-bun.ts` as ESM
  for an installed Bun >= 1.4 on Linux/macOS. `bun run build:bun` stages the
  publishable package in `out/crust-bun`; never publish the workspace template.
  No runtime dependencies, downloader, or postinstall hooks. User modules can
  resolve their own transitive dependencies through ordinary Bun; native
  `mongo` accepts an installed project driver, never an implicit cache install.
  All distributions provide the same `crust` command and share MCP and embedded
  skills. Keep the installed-tarball tests in `tests/bun-distribution.test.ts`
  green, not just source-mode tests. Release publishing stamps both bundle and
  manifest from the tag/commit; the existing binary packages stay unchanged.
- **Loaded is a self-contained directory/archive, not a compiled site binary.**
  `packages/crust-loaded` ships private pinned Bun 1.4.4, `src/index-loaded.ts`,
  site and MongoDB driver dependency trees. It does not include a database.
  The direct archive needs no system Node/npm/Bun; the npm wrapper needs
  Node/npm at installation only and never downloads at runtime. Verify a new
  immutable version before switching; never overlay a running installation.
- **Native/loaded site selection is config-project-owned.** A compatible
  installed project/workspace site wins, including hoisted installs. A declared
  missing, broken or incompatible package is a hard error, never fallback.
  Only loaded falls back when no project selection exists. `src/siteRuntime.ts`
  uses an isolated child and a narrow API bridge; do not expose its whole
  dependency tree, weaken the private HTML brand, or use runtime resolver
  plugins (Bun 1.4.4 does not invoke their onResolve hooks). Pin local site
  for editor types. Managed children keep the active runtime, not PATH Bun.
- Keep the fixture runner semantics backward compatible: 0-arg functions
  resolve, 1-arg functions in `input` receive the setup context, 1+-arg
  functions in `output` are matchers `(actual, ctx)`, async matchers are
  awaited (`diffAsync` — sync `diff` must fail loudly on thenables, never
  truthy-pass a Promise). `output.schema` is a fixed contract (shipped in
  v0.2): a JSON Schema the response body must conform to (validated via the
  mockServer subset validator; extracted before the resolve walk so
  functions inside a schema are never invoked). Schemas are inline only —
  the runner has no spec to resolve against, so a `$ref` anywhere in one is
  a loud error, never a silent pass.

## Tests

`bun test` — the whole suite runs in ~45–55s on the current tree (measured
2026-11-26: 44.3s and 45.9s on consecutive runs, 2584 tests across 81 files,
and that includes `packages/site`'s own suite, which the root run picks up
through the workspace). Keep it in that range. Every feature
lands with tests (see `tests/test-fixture.test.ts` and
`tests/pipeline.test.ts` for the harness patterns — throwaway Bun.serve +
tmpdir fixtures). Pre-commit runs lint-staged (biome) but NOT the suite —
run `bun test` yourself before pushing.

## Publishing (two independent planes)

Both planes ship the SAME invariant: the binary must be published BEFORE the
npm launcher, because the launcher is ~4KB and resolves its ~90MB binary from
whatever the binary channel published. Publishing npm first ships a package
that cannot install itself.

Loaded archives must also be available and checksum-verified before their
wrappers; publish `@lariocpt/crust-site` before dependent editions. Both pipelines
require `utils/release-readiness.ts`: an exact clean approved website commit,
successful website build/example/link gates (SKIPPED is failure), and reviewed
hashed Bun redistribution license/source-provision materials. Public builds
require pinned website/materials repository inputs; LAN builds require
`CRUST_WEBSITE_DIR`, `CRUST_WEBSITE_COMMIT` and
`CRUST_BUN_REDISTRIBUTION_DIR`. See `docs/INTERNAL.md`. Missing external inputs
block publication; synthetic test materials are not legal approval.

- **Public** — `.github/workflows/release.yml`, triggered by pushing a `v*`
  tag. Builds linux/darwin × x64/arm64, uploads them plus `SHA256SUMS` to the
  GitHub Release, then publishes `@lariocpt/crust` to npmjs.org (needs the
  `NPM_TOKEN` repo secret). The version comes from the tag, and the commit the
  tag resolves to alongside it (`gitCommit`; the in-repo default `dev` is what
  an unstamped build keeps) — both stamped into `package.json` before the
  compile — `src/index.ts` imports them for `--version` / `--build-info`, and
  the workflow verifies both out of the compiled binary before uploading.
- **LAN** — Jenkins job `crust`: binary to apps.in.drlario.org (`BASE+sha`),
  launcher to npm.in.drlario.org (`BASE-ci.N.sha`). `BASE` is the root
  `package.json` version minus a trailing `-dev`, and the public plane stamps
  from the tag without reading it — so the release commit must also bump the
  root `package.json` to the release version. It sat at `0.2.0-dev` through
  v0.3.3, and every LAN build since v0.2.4 was mislabeled for it. The
  Jenkinsfile's sh blocks
  are Groovy triple-single-quoted: **escape backslashes** (`\\(` not `\(`) or
  the pipeline won't compile. Sibling containers can't resolve LAN DNS —
  `--add-host npm.in.drlario.org:host-gateway` where needed.

Which plane a published launcher resolves from is the `crust.source` field in
`npm/package.json` (`"apps"` in-repo, restamped `"github"` by the release
workflow), overridable at runtime with `CRUST_SOURCE`. Both paths share one
verify-then-rename download in `npm/lib/install.mjs` — don't fork it.
Details in `docs/INTERNAL.md`.

## Docs are part of the deliverable

`docs/USAGE.md` and the website (the `crust-website` repo) must
describe what the binary actually does — this project once advertised a load
pipeline that didn't parse. If you add or change a capability, update both,
and never document behavior you haven't run through `bun src/index.ts -c`.

This is now enforced, not just asked for: `tests/docs-lint.test.ts` parses every
crust line in `docs/USAGE.md` and `README.md`, `tests/skills.test.ts` does the
same for the embedded skills, and the website's Jenkins `Grammar` stage runs its
examples through `crust --check` using the binary it already mounts. The website
is a separate repo and cannot import the lexer — `--check` is what bridges it.

**The website is the half that gets forgotten.** Enforcement is asymmetric: this repo's suite
fails if `docs/USAGE.md` drifts, but nothing here can fail because `crust-website` drifted — its
Grammar stage only runs in ITS pipeline, on ITS commits. So a change can ship green with the site
still describing the old behaviour, and did: PRs #6–#8 (OpenAPI 3.1 unions, `$ref`'d responses,
numeric bounds) all updated USAGE.md and left the site behind until 2026-09-09. Treat a
behaviour change as unshipped until the `crust-website` PR is open too, and verify it the way its
pipeline does:

    cd ../crust-website && bun run build && bun scripts/lint-examples.mjs ../crust/bin/crust

**`packages/site` has the same shape, with its own bridge.** Its reference
(`packages/site/docs/USAGE.md`) and npm page (`packages/site/README.md`) are
gated by `packages/site/scripts/lint-docs.mjs`, which type-checks every
` ```ts ` fence against the package's public types — `crust --check` cannot
help there because site examples are TypeScript, not crust lines. The gate is
wired into `bun test` through `packages/site/tests/docs.test.ts`, with a
minLines canary like `docs-lint.test.ts` uses, so a scanner that finds zero
examples fails. The website rule applies unchanged: a site behaviour change is
**unshipped** until the `crust-website` PR (its `docs/site/**` pages +
Grammar:site gate) is open too.

Quick facts about `packages/site`: workspace member of the root `package.json`
(`packages/*`), own `package.json` and semver, deps are **`markdown-it` +
`yaml` only**, `engines.bun >= 1.4`, and its tests run inside the root
`bun test` — no separate command needed. It ships as a plain npm package run
under Bun (`bunx @lariocpt/crust-site`). Compiled core/mongo retain the redirect;
native and loaded execute through the strict site adapter. There is no third
compiled site variant — see `docs/INTERNAL.md` for packaging and release gates.

