# @lariocpt/crust-bun

The **crust CLI on your installed Bun runtime**. The same pipelines, REPL,
fixtures, mocks, load gates, logs, MCP server, and agent skills as the clean
standalone distribution, without downloading an executable containing another
copy of Bun.

Requires **Bun >= 1.4 on Linux or macOS**, with `bun` on `PATH`. Crust delegates
shell commands to `sh`; this package does not add Windows support.

## Install

```sh
bun add -g @lariocpt/crust-bun
crust --version
crust -c 'range(1,3) | (n => n * 10)'
```

For a project-local CLI:

```sh
bun add -d @lariocpt/crust-bun
bunx --bun --package @lariocpt/crust-bun crust --help
```

The package contains a Bun-targeted JavaScript bundle, not an embedded runtime.
It has **no runtime dependencies, postinstall hooks, or binary downloader**.
Installing it does not contact GitHub Releases or create a crust binary cache.
Bun itself must already be installed. Updating Bun changes the runtime used by
crust; `crust --build-info` reports that running Bun version, alongside the
release's source version and commit.

`@lariocpt/crust`, `@lariocpt/crust-mongo`, and this package all provide the
**same `crust` command**: choose one for a given global installation. Installing
the original package with Bun still installs its binary launcher; it does not
select this distribution automatically. Without Bun, use
`npm i -g @lariocpt/crust` instead.

## MCP and skills

Configure an MCP host to launch the installed CLI:

```json
{
  "mcpServers": {
    "crust": { "command": "crust", "args": ["mcp"] }
  }
}
```

The host must be able to find Bun and crust on its `PATH`. One-shot MCP tools
start the same JavaScript entry point with the running Bun executable; they
do not fall back to a downloaded binary.

All agent skills are embedded in the bundle and also included as
`skills/<name>/SKILL.md` files in the package:

```sh
crust skills list
crust skills install --all
crust skills install --select crust-cli,crust-mcp
```

Installation is explicit: there is no npm postinstall prompt. The shared skills
installer writes `.agents/skills/` and per-skill links under `.claude/skills/`.

## User modules and MongoDB

User `init.ts`, setup modules, and `.crust.ts` fixtures are loaded by ordinary
Bun from disk. Their package imports resolve from their own locations,
including dependencies with transitive imports.

The clean bundle does not include the MongoDB driver. To use `mongo`, install
it in the project where you run crust:

```sh
bun add mongodb
export MONGODB_URI=mongodb://127.0.0.1/mydb
crust -c 'mongo "db.widgets.find({})"'
```

A missing driver is an error, not a silent no-op. This optional project-local
dependency is different from the standalone `@lariocpt/crust-mongo` binary,
which bundles the driver.

## Site builds

`@lariocpt/crust-site` and `mongodb` are optional project peers, not auto-installed
runtime dependencies. To enable site builds, install a compatible local site
package (`^0.4.2` with adapter contract 1):

```sh
bun add -d @lariocpt/crust-site
crust site build ./site.config.ts
crust site dev ./site.config.ts
```

Selection follows the config's owning package/workspace and supports hoisted
workspace installs. It does not depend on shell cwd or arbitrary global
packages. Declared but missing, broken or incompatible installations fail.
Config, layouts and engine share the selected canonical package. No package
is installed by a runtime command.

For a self-contained alternative, `@lariocpt/crust-loaded` includes a private
pinned Bun, site and MongoDB driver. Its bundled site is used only when no
project site is selected; project dependency failures never trigger fallback.
The MongoDB database server is not included. Both editions provide `crust`.

## Build from a checkout

From the repository root:

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build:bun
cd out/crust-bun
bun pm pack --ignore-scripts
```

The build stages a complete publishable package in `out/crust-bun`, using
`src/index-bun.ts` and the root manifest's version and `gitCommit`. Release builds
stamp that manifest from the tag before bundling, just like the binaries.
The build script itself is not shipped. Public publishing is performed by the
repository's tag-driven release workflow, not by these local build commands.

## Independent release status

The tag-driven workflow verifies and publishes this edition independently of
loaded archives and compiled binaries. Tests, type checking and linting must
pass; the exact packed tarball is installed offline and consumer-tested before
publication. Publication uses that same tarball, not a second build. Any
incorporated third-party code must retain its required notices.

Bun-native can therefore be available while loaded or compiled publication is
blocked. Its success does not approve Bun runtime redistribution or announce
availability of another edition. Runtime-bearing editions retain their reviewed
website and runtime-material gates. This runtime-free edition does not require
those cross-repository inputs.

Release verification and packaging use one resolved, genuine Git tag commit;
manual dispatch cannot substitute a similarly named branch. Stable versions
use `latest`; prereleases use `next`. New versions are published first under
`release-<version>`, then promoted only if the channel would move forward in
SemVer order. Publication is serialized per registry across versions, so delayed
older releases do not demote those channels. An existing
version is accepted on retry only when its package name, version, source commit
and archive integrity match; retries can finish a failed channel promotion.
GitHub Packages mirrors the same tarball in a
separate job; a mirror failure does not undo npmjs publication and can be retried
without republishing npmjs. Check the individual workflow jobs for each outcome.
The optional site peer remains separately published; this package does not
install it or wait for the loaded edition's site publication step.

Full reference: https://github.com/lariocpt/crust/blob/main/docs/USAGE.md

MIT © Lario Borges
