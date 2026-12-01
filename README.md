# crust

[![npm version](https://img.shields.io/npm/v/@lariocpt/crust?label=npm)](https://www.npmjs.com/package/@lariocpt/crust)

**Mock it, test it, load it, tail it: the whole test stack baked into one
binary.** Spec-driven, generated, zero dependencies.

Never reports a false pass — a run that measured nothing fails.

An OpenAPI mock server, fixture suites generated from the spec, load gates
CI can fail on, a process orchestrator, and a link checker — every tool
composes on the same `|` / `.pipe()` stream, driven from an interactive REPL, a
`crust -c` one-liner, a `.crust` script, or as a one-shot command from your
shell (`crust mock-server openapi.yaml -p 4000`).

Battle-tested by dogfooding against a real 97-operation production API:
406 generated fixtures, spec-driven mocking for two client apps, and the
load pipelines below — all run through the released binary.

**npm:** [@lariocpt/crust on npmjs](https://www.npmjs.com/package/@lariocpt/crust) —
`npm i -g @lariocpt/crust` installs a small launcher that downloads the same
sha256-verified release binary (channels below).

**Already using Bun?** `bun add -g @lariocpt/crust-bun` installs the same CLI as
a JavaScript bundle on your existing Bun runtime — no embedded runtime, binary
download, or postinstall hook. Requires Bun >= 1.4 on Linux or macOS.

**Documentation:** https://lariocpt.github.io/crust-website/

## Install

The standalone channels resolve the same prebuilt binary and verify its published
sha256 before it is ever executable — no clone and no Bun on the target machine:

```bash
curl -fsSL https://raw.githubusercontent.com/lariocpt/crust/main/install.sh | bash
npm i -g @lariocpt/crust
```

The installer drops the binary in `~/.local/bin` (override with `--dir`); the
npm package is a small launcher that fetches the same release asset on first
use. Prebuilt binaries cover linux and macOS on x64 and arm64.

A **mongo variant** of the binary bundles the MongoDB driver so the `mongo`
builtin works out of the box: `bash -s -- crust-mongo` on the installer, or
`npm i -g @lariocpt/crust-mongo`. The clean default stays zero-dependency and
points at the variant when `mongo` is used on it.

### Bun-native distribution

With **Bun >= 1.4** already installed and on `PATH`:

```bash
bun add -g @lariocpt/crust-bun
crust --version
crust -c 'range(1,3) | (n => n * 10)'
```

For a project-local CLI, use `bun add -d @lariocpt/crust-bun` and
`bunx --bun --package @lariocpt/crust-bun crust --help`.
This package has no runtime dependencies and needs no GitHub binary cache.
Pipelines, the REPL, scripts, `crust mcp`, and `crust skills install` use the
same source as the clean binary. User fixtures and `init.ts` can import
project packages with transitive dependencies through normal Bun resolution;
`mongo` can use a project-local `bun add mongodb` installation.

### Loaded distribution

`@lariocpt/crust-loaded` provides the CLI, a private pinned Bun, the site
builder and MongoDB driver with their complete runtime dependencies. It
does not include a MongoDB server. Its platform archive runs without
system Bun, Node or npm; keep the complete directory and run `bin/crust`.
The npm installation route needs npm/Node for installation only:

```bash
npm i -g @lariocpt/crust-loaded
crust --build-info
```

The npm wrapper verifies and installs the same platform archive at install
time, never on first command. If install scripts are disabled, follow the
explicit installer instruction; commands fail instead of downloading.
See [loaded installation and updates](packages/crust-loaded/README.md).

All editions provide **the same `crust` command** — choose one globally.
Compiled core is the standalone choice; Bun-native uses your Bun and
optional project packages; loaded carries a private runtime and tools.
The existing `@lariocpt/crust-mongo` compiled variant remains supported.
Installing `@lariocpt/crust` with Bun still selects the binary launcher,
not the Bun-native edition. Compiled crust embeds Bun; it is not Node-native.
Linux and macOS are supported; this does not add Windows shell support.

Native and loaded execute `crust site build|dev`. A compatible project
`@lariocpt/crust-site` is selected relative to the config's project/workspace, not
shell cwd. A declared but missing, broken or incompatible project package
fails without fallback. Only loaded falls back to its bundled site when
there is no project selection. Pin `@lariocpt/crust-site` locally for editor types
and CI. Compiled core/mongo keep their nonzero site redirect.
Runtime commands never install optional packages or expose loaded's private
driver as a project import.
See the [Bun package README](packages/crust-bun/README.md) for details.

### Build from source

Any other platform, or a working copy you intend to change:

```bash
git clone https://github.com/lariocpt/crust.git ~/.crust && ~/.crust/scripts/install-from-source.sh
```

### Comparing releases

A tag is a release, and a docs-only tag still ships a fresh ~90 MB binary —
v0.3.1 over v0.3.0 changed nothing but prose, and proving the two binaries
were code-identical used to mean a manual A/B of the two cached copies. Every
binary now answers for itself: `crust --build-info` prints its provenance as
JSON — the version, the source commit it was built from (`gitCommit`), the Bun
runtime, and the platform:

```bash
crust --build-info
```

```text
{
  "version": "0.3.1",
  "gitCommit": "9f2c1b8…",
  "bun": "1.4.3",
  "platform": "linux-x64"
}
```

The release workflow stamps the commit the tag points at into the binary, so
two releases with equal `version` + `gitCommit` are builds of the same source
tree — and `git diff v0.3.0..v0.3.1` in a checkout of the repo shows exactly
what (or nothing) changed. That is how a docs-only release proves itself as
one, in one command per binary. The npm launcher caches one directory per
version, so the comparison is:

```bash
~/.cache/crust/0.3.0-linux-x64/crust --build-info
~/.cache/crust/0.3.1-linux-x64/crust --build-info
git diff v0.3.0..v0.3.1
```

The curl channel installs a single binary into `~/.local/bin`; to keep two
releases side by side, install the older one into its own directory with the
installer's own options (`--version v0.3.0 --dir /opt/crust-0.3.0`), and the
same two `--build-info` commands compare them. Builds from an unstamped tree
(dev, local) report `gitCommit: "dev"`.

## What it looks like

Every line below is a real one — this README is parsed against the live grammar
on each `bun test`, so an example that stopped working fails the build.

**Fixture tests.** `.crust.ts` fixtures with `setup()` context, async matchers
and JUnit for CI; `-n/-j` turns any fixture into a stress run with p50/p95/p99.

```crust
test-fixture "tests/api/**/*.crust.ts" -j 8 -o reports/api.junit.xml
test-fixture tests/api/checkout.crust.ts -n 500 -j 32 -o reports/stress.json
```

Or a whole CRUD suite as one `.pipes` file — one pipeline per line, chained
with `capture`:

```crust
{"name": "Court"} | POST $BASE/api/buildings -H "authorization: Bearer $TOKEN" | assert (r => r.status === 201) | (r => r.json()) | capture BID (b => b.building.id)
GET $BASE/api/buildings/$BID -H "authorization: Bearer $TOKEN" | expect 200
test-pipes "tests/**/*.pipes" -s tests/seed.setup.ts -b -o reports/pipes.junit.xml
```

**Load testing that CI can gate on.** Thresholds are `assert` composition, so a
failure names the predicate and exits non-zero. A run that measured nothing is
tagged `empty` and refused — `{count: 0, p95: 0}` never passes a gate. The
primary CI pattern is report-preserving and status-first — `stats --out`
before the gates, status gated before latency or rate
([CI load gates](https://lariocpt.github.io/crust-website/docs/recipes/ci-load-gates/)):

```crust
load 30s 200/s | parallel 50 | GET :3000/health | expect 200 | stats | assert (s => s.p95 < 250)
load 10s 50/s, 5m 200/s | parallel 200 | GET $BASE/api/search | stats --every 15 | assert (s => !s.window || s.p99 < 800)
load 30s 100/s | parallel 50 | GET :3000/health | stats --out load/last.json | assert (s => Object.keys(s.status).every(k => k.startsWith("2"))) | assert (s => s.timedOut === 0) | assert (s => s.redirectRefused === 0) | assert (s => s.p95 < 200) | assert (s => s.rps > 80)
```

**A persistent mock server from a Swagger/OpenAPI spec.** Example-first
responses, stateful CRUD persisted to sqlite or postgres so it survives a
restart, seeded from a file, with spec-violating requests rejected as 422.

```crust
mock-server ./openapi.yaml -p 4010 --state ./.crust/mock.sqlite --seed seeds/dev.json --validate
{"thing": {"name": "x"}} | POST :4010/api/things | expect 201 | (r => r.json()) | capture TID (t => t.thing.id)
```

Point it at a *real* API instead and it becomes a conformance audit — every
request forwarded untouched, every spec violation recorded:

```crust
mock-server ./swagger.json -p 4747 --proxy http://localhost:3001 --report violations.ndjson
```

**SQL assertions, inline.** Rows stream one item each, so the database is just
another stage. An empty result **fails** rather than passing quietly.

```crust
sql "SELECT count(*)::int AS c FROM buildings WHERE name = 'Court'" | assert (r => r.c === 1)
sql "SELECT status FROM orders WHERE id = ?" $OID | assert (r => r.status === "paid")
```

**Pretty logs from every service at once.** `procs` merges stdout and stderr
from any number of processes into one stream of `{proc, stream, line}` items —
filter them as objects, then hand the text to `pino-pretty`. Local
`node_modules/.bin` is on PATH the way `npm run` does it, so no global install.

```crust
procs({api: "bun run dev", worker: "bun run worker", db: "docker compose logs -f postgres"}) | (l => l.line) | pino-pretty --colorize
procs({api: "bun run dev", worker: "bun run worker"}) | filter (l => l.stream === "stdout") | (l => l.line) | pino-pretty --colorize --minimumLevel warn
```

**Interactive log querying.** `logs` holds one live stream and lets you iterate
on filters against its buffered past *and* live future — every query is ordinary
pipeline grammar, so nothing new to learn.

```crust
logs procs({api: "bun run dev", worker: "bun run worker", db: "docker compose logs -f postgres"})
logs docker logs -f my-app
```

At its prompt, each line runs over the buffer and then live until Ctrl-C:

```text
logs> filter (l => l.proc === "api") | (l => l.line) | grep -i timeout
logs> json on
logs> filter (e => e.level >= 50) | stats --every 5
logs> search "connection reset"
logs> buffer 50000
```

**Agent skills.** Ten SKILL.md guides that teach a coding agent to drive
crust — pipelines, fixtures, mocks, load runs, `procs` — installed from the
binary itself into `.agents/skills/`, the cross-client directory Codex, Cursor
and OpenCode read, with a link per skill under `.claude/skills/` because Claude
Code is the one mainstream host that doesn't read the standard path:

```bash
crust skills install            # on a terminal: pick which ones, per target
crust skills install --all      # every skill, no menu
crust skills install --select crust-cli,crust-logs
crust skills install --global   # target ~/.agents/skills/ instead of ./.agents/
```

The menu shows each skill's status **in the target it would actually write to**
(`current`, `not installed`, `EDITED locally`), and `g` switches between the
project and `~/.agents/skills` — recomputing them, since a skill current here
can be missing there. A `.claude/skills/<name>` directory crust did not write is
left alone and reported; `--force` is what says it may become a link. Declining
exits `0`. Piped or non-TTY installs (CI) keep installing everything. Installed
from npm, `npm install` asks once — silently skipped on CI, when output is
piped, for a global install, or when crust skills already sit in either path;
`CRUST_NO_SKILLS=1` stops the question for good.

**MCP server.** `crust mcp` speaks the Model Context Protocol over stdio, so an
MCP-capable agent (OpenCode, Claude Code, Codex, Cursor) drives crust directly —
every capability is a first-class tool, not a shell to fumble through. One-shot
tools (`crust_run_line`, `crust_check_line`, `crust_test_fixture`,
`crust_load_run`, …) run a fresh crust process per call; lifecycle tools keep a
**mock server, a supervised `procs` runner, or a buffered `logs` session open
across calls** and tear them down honestly on exit. A nonzero run is always an
`isError` result with the verbatim output — never a false pass:

```bash
# register with any MCP host (OpenCode / Claude Code style):
# { "mcpServers": { "crust": { "command": "crust", "args": ["mcp"] } } }
printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}\n{"jsonrpc":"2.0","method":"notifications/initialized"}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n' | crust mcp
```

The `crust-mcp` skill teaches an agent which `crust_*` tool fits which task.

## What crust is not

Not a login shell and not a bash replacement — plain shell lines are
delegated to `sh -c` untouched; `Ctrl-C` cancels the running line and `&`,
`jobs`, `fg`, `bg`, `wait %N` and `kill %N` are job control — though Ctrl-Z
suspends crust's own pipelines and builtins, not a foreground child's terminal;
a plain `FOO=x` line is session
state that persists, the same code `export` runs (only the `FOO=x cmd`
prefix is transient). The full list lives in
[Limits](docs/USAGE.md#limits).

## Docs

- [https://lariocpt.github.io/crust-website/](https://lariocpt.github.io/crust-website/) — the rendered documentation site: quickstart, recipes,
  agent skills, and the pipe-shorthand-vs-TypeScript comparison.
- [docs/USAGE.md](docs/USAGE.md) — user-facing reference: sources, transforms, sinks, builtins, editor keybindings, `init.ts` configuration, examples, limits.
- [docs/spec/v0.1-contract.md](docs/spec/v0.1-contract.md) — the green-light test contract.
- [docs/PLAN.md](docs/PLAN.md) — design notes.

## Dev

```bash
bun install
bun test          # red/green TDD harness
bun src/index.ts  # try the REPL
bun run build:bun # stage the publishable Bun-native package in out/crust-bun
```
