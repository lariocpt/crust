# crust — usage

Mock it, test it, load it, tail it: the whole test stack baked into one binary. Spec-driven, generated, zero dependencies — and it never reports a false pass. Shell commands, TypeScript lambdas, HTTP verbs, globs, and parallel workers all compose under one `|` / `.pipe()` model; the mock server, fixture runners, and load pipelines are builtins on that same stream. v0.2.

**Mental model:** every crust line is an inline JavaScript global-scope script run in Bun. Whether it arrives from the REPL, `crust -c`, piped stdin, or a `.crust` file, the line runs in a Bun context where `Pipeline`, `range`, `GET`/`POST`, `parallel`, `$` (Bun.$), and anything you registered in `~/.config/crust/init.ts` are globals. Shell commands and TS lambdas are equal citizens; both are stages on the same pipeline.

## Contents

- [Install](#install)
- [Hello world](#hello-world)
- [One-liners, scripts, and stdin](#one-liners-scripts-and-stdin)
- [The Pipeline model](#the-pipeline-model)
- [Shell-line syntax](#shell-line-syntax)
- [CI gates: thresholds, baselines, exit codes](#ci-gates-thresholds-baselines-exit-codes)
- [HTTP result shapes](#http-result-shapes)
- [Shorthand fixture grammar](#shorthand-fixture-grammar)
- [TypeScript API](#typescript-api)
- [Builtins](#builtins)
- [test-fixture](#test-fixture)
- [test-pipes](#test-pipes)
- [What evidence does your test produce?](#what-evidence-does-your-test-produce)
- [gen-fixtures](#gen-fixtures)
- [mock-server](#mock-server)
- [verify-web-links](#verify-web-links)
- [logs — interactive log searching](#logs--interactive-log-searching)
- [MCP server (`crust mcp`)](#mcp-server-crust-mcp)
- [Editor keybindings](#editor-keybindings)
- [Job control](#job-control)
- [Configuration (`init.ts`)](#configuration-initts)
- [Examples](#examples)
- [Limits](#limits)

---

> This reference is also published, searchable and cross-linked, at
> [https://lariocpt.github.io/crust-website/](https://lariocpt.github.io/crust-website/).

## Install

The standalone channels resolve the same prebuilt binary and verify its published
sha256 before it is ever executable:

```bash
curl -fsSL https://raw.githubusercontent.com/lariocpt/crust/main/install.sh | bash
npm i -g @lariocpt/crust
```

Two binaries ship per platform. The default one is zero-dependency; the
**mongo variant** bundles the MongoDB driver so the `mongo` builtin works
out of the box (it is a few MB larger and otherwise identical):

```bash
curl -fsSL https://raw.githubusercontent.com/lariocpt/crust/main/install.sh | bash -s -- crust-mongo
npm i -g @lariocpt/crust-mongo
```

They install the same `crust` command — pick one channel; installing both npm
packages globally conflicts by design. On the clean binary, `mongo` fails
loudly and names the variant to install; nothing else differs.

Prebuilt binaries cover linux and macOS on x64 and arm64; on anything else,
build from source with `scripts/install-from-source.sh`. (Internal LAN
channels are documented in [docs/INTERNAL.md](INTERNAL.md).)

### Bun-native package

If **Bun >= 1.4** is already installed on Linux or macOS, use the JavaScript
distribution instead of downloading an executable with an embedded runtime:

```bash
bun add -g @lariocpt/crust-bun
crust --version
crust -c 'range(1,3) | (n => n * 10)'
```

For a project-local installation: `bun add -d @lariocpt/crust-bun`, then
`bunx --bun --package @lariocpt/crust-bun crust --help`.
The package has no runtime dependencies, downloader, or postinstall hook.
`bun` must remain on `PATH`; updating it updates crust's runtime too.
`crust --build-info` reports that running Bun version, with the release's
stamped source version and commit.

The CLI, MCP server (`crust mcp`), and embedded agent skills are shared with
the clean binary. Install skills explicitly with `crust skills install --all`
or `--select crust-cli,crust-mcp`; there is no install-time prompt.
User fixtures and `init.ts` resolve their own installed packages, including
transitive dependencies. To use `mongo`, install its optional driver in your
project with `bun add mongodb`; a missing installed driver fails loudly.
To enable `crust site build|dev`, install its optional project peer with
`bun add -d @lariocpt/crust-site`. Native uses the compatible package belonging to
the config's project/workspace, including supported hoisted installations.
Missing, broken or incompatible project dependencies fail without installing.

The Bun-native, clean-binary, and mongo-binary packages all install the same
`crust` command: **choose one for a global installation**. Installing
`@lariocpt/crust` using Bun still installs the original binary launcher;
select `@lariocpt/crust-bun` explicitly. This distribution still delegates
shell stages to `sh` and does not add Windows support.

### Loaded package and archive

`@lariocpt/crust-loaded` includes a private pinned Bun, native CLI,
`@lariocpt/crust-site`, MongoDB driver and their runtime dependency trees. MongoDB
itself is not included. Keep the complete platform directory together and
run `bin/crust`; direct archives require no system Bun, Node or npm.
Verify the archive against the release's SHA256SUMS before extracting.

`npm i -g @lariocpt/crust-loaded` installs a thin wrapper that verifies and
extracts that same archive at installation only. npm/Node is needed for
installation, not runtime. Disabled install scripts require the explicit
installer command reported by the wrapper; first use never downloads.
Choose one global `crust` provider across core, native, loaded and legacy
mongo. Compiled core embeds Bun, not a Node-native runtime.

Loaded does not change global Bun or PATH. Its managed site workers and MCP
children use its private runtime. Runtime commands never install packages;
user fixture/config dependencies remain project-owned. For updates, install
and verify a new immutable version directory before switching your link.
Do not overlay a running installation. Updating global Bun does not patch
loaded: update loaded itself for runtime/dependency security fixes.
See [the loaded README](../packages/crust-loaded/README.md).

Then launch `crust` for the REPL — or skip straight to
[one-liners and scripts](#one-liners-scripts-and-stdin) and call it from bash/zsh/fish; crust is
not a login shell and doesn't want to be one.

## One-liners, scripts, and stdin

Crust is designed to be called from bash/zsh/fish for the one-liners where its pipeline syntax wins — and the same fail-fast runner powers `.crust` script files and piped stdin:

```bash
crust -c 'range(0,99) | parallel 20 | GET :3000/health | expect 200 | stats'
crust -c 'ls *.json | (s => JSON.parse(await Bun.file(s).text())) | (j => j.id)'
crust -c 'src/**/*.ts | wc -l'
```

`-c` runs the line through the full pipeline parser and exits with the line's status. Your `~/.config/crust/init.ts` is still loaded, so any `crust.fn(...)` registrations are available.

| Flag | Effect |
|---|---|
| `crust` | Interactive REPL (default, when stdin is a TTY). |
| `crust <file.crust> [args…]` | Run a script file and exit. Blank lines and `#` comments are skipped (so a `#!/usr/bin/env crust` shebang works), and execution is **fail-fast**: crust stops at the first failing line and exits with *its* code. Extra arguments are the script's **positional arguments** — `$0` is the path, `$1`…`$9` the rest, plus `$#`, `$@`/`$*` — expanded wherever an env var is ([Script arguments](#script-arguments)). A file is a script only when it is the **first** argument and no extra argument selects a command instead (next row). An unreadable file exits 127. A line ending in `\` continues on the next line (see [Continuing a line](#continuing-a-line)). This mode never reads stdin itself, so a shell stage inherits your pipe and consumes it — don't pipe data into a script that also wants it. |
| `crust <tool> [args…]` | Run a **tool builtin** as a shell command: `crust skills install`, `crust mock-server openapi.yaml -p4000`, `crust test-fixture 'fixtures/*.crust.ts' -j8`. The flags are the ones documented under each builtin in [Builtins](#builtins), and `crust <tool> --help` prints them. The names that work are the ones that need nothing from a live session: `skills`, `test-fixture`, `test-pipes`, `gen-fixtures`, `mock-server`, `verify-web-links`, `site`. The session builtins (`cd`, `export`, `alias`, `unalias`, `source`, `dotenv`, `exit`, `help`, `history`) are deliberately **not** reachable this way — a one-shot process has no session to change, and a command that quietly does nothing is worse than one that refuses. `logs` is refused too, for a different reason: its argument is the rest of the line **verbatim** (a `procs({...})` literal), which argv cannot carry without re-lexing it. Either refusal is exit 2 and names the builtin — not `cannot read cd`, which in a binary printing its own name reads as a broken install. A file that exists wins when it is the only argument, so `crust skills` runs `./skills`; adding any flag selects the tool. |
| `cmd \| crust` | With stdin piped, crust reads it to EOF and runs the lines exactly like a script file — same comment handling, same fail-fast exit codes, same `\` continuation. Because stdin is drained up front — **only in this mode** — shell stages inside the script see EOF on their stdin. Piping **data** (not a program) is the [`stdin` source](#reading-piped-stdin-stdin-source)'s job: `docker logs -f app \| crust -c 'stdin \| grep ERROR'`. |
| `crust -c <line>` | Run one line and exit. Multi-line strings split on `\n`, skip blanks and `#` comments, honour `\` continuation, and are **fail-fast**: crust stops at the first failing line and exits with *its* code (previously a later success masked an earlier failure). |
| `crust --env-file <path> …` | Load a `.env` file (same parser as the [`dotenv` builtin](#dotenv), overwrite mode) *before* any run mode — `-c`, a script, piped stdin, or the REPL — and before `init.ts`, so config code sees the vars. The "loaded" note goes to **stderr** (a `-c` pipeline's stdout stays clean), and a **missing file exits 2 loudly** — this flag exists to replace shell shims whose silent env failures made runs measure the wrong thing. Doesn't combine with `--check` (parse-only by contract). |
| `crust -h`, `--help` | Show usage. |
| `crust -V`, `--version` | Show version. |
| `crust --build-info` | Print the build's **provenance** as JSON on stdout (exit 0, nothing on stderr): `version`, `gitCommit` — the commit the binary was built from, stamped into `package.json` by the release workflow from the commit the tag resolves to (`dev` for builds from an unstamped tree: dev, local, and the LAN plane, which carries its sha in the version string) — `bun` (the runtime it was compiled with), and `platform` (`linux-x64` style, as in the release asset names). The key set is the contract — nothing else is printed. This is the release-comparison primitive: two releases with equal `version` + `gitCommit` are builds of the same source tree, and `git diff vA..vB` in a checkout shows what (or nothing) changed, so a docs-only release proves itself without an A/B run. The npm launcher's one-directory-per-version cache (`~/.cache/crust/<version>-<platform>-<arch>/`) makes the comparison one `--build-info` per release (see [Comparing releases](../README.md#comparing-releases)). |

### How to read the examples in this document

Every example that starts with a tool name — `mock-server ./openapi.yaml -p4000`,
`test-fixture fixtures/*.crust.ts`, `skills list` — is a **crust line**. From a shell,
name the tool the way you would name any other command and keep its flags:
`crust mock-server ./openapi.yaml -p4000`, or `bunx crust skills install` with the npm
launcher. The same line also runs at the REPL, inside a script, and under `crust -c`,
which is where the **session** builtins live — `cd`, `export`, `alias`, `source`,
`dotenv`. Those change state a one-shot process does not have, so `crust cd /tmp` is
refused rather than silently ignored.

### Continuing a line

A line ending in `\` continues on the next one. The two lines are joined with a
single space and the continuation's leading whitespace is dropped, so a long
pipeline can be written one stage per line:

```crust
range(1,50) | stats \
  | assert (s => s.count === 50)
```

This works in a script file, in piped stdin, in a multi-line `-c`, and in
`--check` (which uses the same splitting as the runtime, so a checked block is
the line crust actually runs). And at the REPL: a line ending in a single `\`
drops to a `…` continuation prompt and the buffer submits whole on a complete
line. The REPL goes one further — an **unbalanced quote (`"`, `'`, `` ` ``) or
an unclosed `(` continues too** — so a paste of a multi-line JSON literal, or
a heredoc body inside a shell stage (the join keeps the real newlines, which
a `\` join would destroy), survives the Enter. The assembled entry is one
line: one history item, `↑` recalls it whole, and the REPL and the script
agree character for character on what runs.

Two edges, both tested:

- Only an **odd** run of trailing backslashes continues. A line ending in `\\`
  is an escaped backslash and stays its own line. The REPL is stricter: a
  *single* trailing `\` continues there — a longer odd run (`\\\`) is already
  complete, so a mistype errors immediately instead of hanging at a third
  prompt.
- Continuation is **never inferred from indentation** (the REPL's
  unbalanced-quote/bracket rule aside). A line that starts with `|` without a
  preceding continuation is two lines, and the second is the empty-stage
  refusal — put the `\` on the line above it.

The unbalanced rule is what a pasted multi-line JSON literal relies on — held
at the `…` prompt until it balances, then submitted as one line (the paste
below prints `2` and `4`):

```crust
range(1,2) | (n => ({
  "n": n,
  "doubled": n * 2
})) | (r => r.doubled)
```

Before this existed, every multi-line example in this file and on the website
was a bug: a trailing backslash is a shell metacharacter, so the line was
classified `shell`, handed to `sh -c`, and answered `syntax error near
unexpected token` — while both doc linters joined `\`+newline before parsing,
which is exactly how those examples stayed green in CI and died in a terminal.

### Script arguments

`crust deploy.crust prod staging` takes positional arguments the way `sh
deploy.sh prod staging` does — `$0` is the script's path, `$1`…`$9` the rest,
`$#` the count, `$@`/`$*` all of them space-joined. They expand **exactly where
an env var does** ([Where `$VAR` expands](#where-var-expands)): URLs, `-H`
header strings, JSON-literal sources, `stats --out` paths, registered-fn args,
tool-builtin args — and nowhere else.

```crust
# deploy.crust — the whole table in one line
{"zero": "$0", "one": "$1", "two": "$2", "def": "${2:-dev}", "n": "$#", "all": "$@"}
```

```bash
crust deploy.crust prod staging
# {"zero":"deploy.crust","one":"prod","two":"staging","def":"staging","n":"2","all":"prod staging"}
crust deploy.crust -- prod
# `--` after the path separates crust's argv from the script's; prod is $1
```

Outside script mode — the REPL, `-c`, piped stdin — the positionals are
**empty, not absent**: `$0`/`$N` expand to `""` and `$#` to `"0"`, never the
literal text; a position you didn't pass is empty for the same reason, and `$#`
is the guard, the way it is in sh. Quoting is sh's too: `crust s.crust "a b"`
is one `$1`, and `$10` is `$1` followed by `0`, as in sh.

The edges, all measured:

- **Shell stages** never call the expander: `sh -c` runs without positionals,
  so there `$1` is sh's own and always empty. Carry one across by expanding it
  on a crust stage and piping the value in: `{"v": "$1"} | (x => x.v) | tr -d
  '\n'`.
- **Source patterns** don't expand either: `read $1` looks for a file named
  `$1` and fails loudly; `range(N,M)` takes lexer-level literal integers, so
  `range($1)` is a shell stage, not a range.
- **Assignment values** expand env names only: `FOO=$1` stores the literal
  `$1`. Move a positional into the environment with `capture` instead —
  `{"v": "$1"} | (x => x.v) | capture ENV` — then use `$ENV`.
- **Fn args are positionals, not SQL placeholders**: `sql "… WHERE name = $1"`
  expands the script's `$1` into the query; the bound-parameter placeholder is
  `?` — `sql "… WHERE name = ?" "Court"`. Crust rewrites `?` to `$n` for `postgres://`/`postgresql://`
  URLs and leaves every other dialect's query byte-for-byte as written (sqlite's
  placeholder really is `?`, mysql's is too). Two edges: Postgres's jsonb `?`
  operator (`WHERE data ? 'key'`) reads as a placeholder in a query that also binds
  parameters, so spell it `jsonb_exists(data, 'key')`; and a query that arrives
  unfinished — `$1` expanded to nothing, so it ends on `= ` — now fails with
  `sql: $n in this query is a script POSITIONAL argument…` instead of the driver's
  `syntax error at end of input`.
- **`source <file> [args…]`** hands the args to the *sourced* file — its `$0`
  is its own path — and restores the caller's positionals when the file ends.

`examples/args.crust` prints every shape above and runs as
`crust examples/args.crust prod staging`.

### Checking a line without running it

`crust --check '<line>'` parses and exits — 0 if every line parses, 1 with the
parse error otherwise. It builds the pipeline but never drains it, and every
source is lazy: it does not execute the documented stages, send their HTTP
requests, or open their referenced data files. It can launch `sh -n` for
shell-stage syntax checks; “parse only” does not mean “no child process”:

```bash
crust --check 'range(0,999) | parallel 50 | GET :3000/health | expect 200 | stats'
# ok: 1 line(s) parse

crust --check 'read /nonexistent/*.json | POST :3000/x'   # ok — no data read or request sent
crust --check 'time warmup | range(1,3)'
# crust: time: the label must be quoted — did you mean `time "warmup"`?
```

It also validates BUILTIN invocations against each CLI's own flag spec, so
`crust --check 'test-pipes --bogus x'` and a `mock-server` with no spec both
fail — the parser alone treats a builtin line as an opaque shell stage and would
call either one fine.

And it validates SHELL stages by asking `sh` itself, in noexec mode (`sh -n`),
which parses a command and cannot execute it (`cat > f` under `-n` does not
create `f`). crust's parser cannot see inside a shell stage, so before this a
line malformed enough to be classified as one checked clean and then exited 2
the instant it ran — `range(1,` did exactly that:

```bash
crust --check 'range(1,3) | head -('
# crust: shell stage does not parse (stage: head -(): sh: -c: line 1: syntax error near unexpected token `(`
```

The runtime runs the same preflight before any stage of a **mixed** line: a
shell stage whose text does not parse exits **2**, naming the stage, and nothing
has run. Before this, the error in stage N surfaced only when stage N's own
`sh -c` child exited — after stages 1..N-1 had already run theirs
(`touch f | base64 | head -(` exited 2 and left `f` behind). A pure-shell line
is one `sh -c`, which sh parses atomically, so its own stderr is the answer
there; and 127 (command not found) is a runtime error the preflight cannot see.

That makes it the linter for documented examples: blank lines and `#` comments
are skipped and `\` continuations are joined — the same splitting the runtime
does — so a whole fenced block can be piped in as one argument. crust's own
suite lints every ```crust example in the shipped agent skills this way.

One edge to know when CI runs this over a docs file: `$VAR` is expanded from the
**real environment** while the line is being built, so `--check` proves a line
parses *for that environment*. An unset variable inside a JSON literal makes the
literal malformed before anything runs — `--check '{"n":$N}'` is a JSON parse
error with `N` unset and `ok` with `N=7` — while a URL, a header value or a
`read` path is never parsed as JSON and checks clean whatever the variable
holds. The lint therefore catches the shape mistakes a docs file can actually
contain, and says nothing about values it never saw.

## Hello world

```text
~/Projects (main) $ echo hello
hello
~/Projects (main) $ range(0, 3) | (x => x * 2)
0
2
4
6
~/Projects (main) $ ls bin
crust
~/Projects (main) $ alias g=git
~/Projects (main) $ alias
alias g='git'
~/Projects (main) $ exit
```

## The Pipeline model

Every command in crust produces a stream — a `Pipeline<T>`. Stages compose under `|` (shell-line) or `.pipe()` (TypeScript). Three roles:

| Role | What it does | Examples |
|---|---|---|
| **Source** | Produces a stream | `ls`, `range(0,9)`, `**/*.ts`, `GET <url>` |
| **Transform** | Stream-in, stream-out | shell command, `(x => …)`, `filter (x => …)`, `POST <url>` |
| **Sink** | Stream-in, value-out | stdout (default), `write`, `dest` |

The shell parser classifies each `|`-separated stage by looking at its first token:

| Trigger | Stage kind |
|---|---|
| Contains `*` / `?` / `[…]` | Glob source |
| Matches `range(a, b)` | Range source |
| Matches `load <dur> <rate>[, …]` | Paced load source (malformed spec = hard error; bare `load` = shell) |
| Starts with `{` or `[`, and parses or is tight JSON-shaped text (`{"n":$N}`, `[1,$N]`) | JSON-literal source (a half-typed literal = hard error, never shell). The *spaced* shell shapes — `{ echo a; echo b; } \| cat`, `[ -f f ] && echo ok` — are shell stages |
| Starts with `read <path\|glob>` | Whole-file source — one item per matched file |
| Starts with `tail <path>` (with optional `-F` / `-n N`) | Native `tail` source |
| Starts with `(` and contains `=>` | TypeScript lambda |
| Starts with `assert (` | Assert stage — falsy or empty upstream fails the pipeline |
| Starts with `filter (` | Filter stage — keeps items whose predicate is truthy; falsy items (`0`, `""`, `null`…) are dropped, async predicates awaited, an empty result passes silently |
| Matches `capture NAME [(fn)]` | Capture stage — writes `process.env.NAME` for later lines |
| Matches `expect NNN` or `expect Nxx` | Expect stage — status equality or class (`2xx`…`5xx`) |
| Matches `stats [--every N] [--out f.json]` | Stats stage (unknown flags fall through to shell) |
| Starts with `GET` / `POST` / `PUT` / `PATCH` / `DELETE` | HTTP stage (`-H` headers, `--timeout <dur>`, `--redirect <mode>`, `$VAR` expansion, `:port` shorthand; unknown `--flags` are errors) |
| First token is a builtin name | Builtin (no piping; in-process dispatch) |
| First token is a `crust.fn`-registered function | Registered function (per-item transform) |
| Anything else | Shell stage — handed to `sh -c "<text>"` |

Single-stage pure-shell lines (`ls -la`, `git status`) are short-circuited: crust execs `sh -c` with **inherited stdio** so colors, paging, and TUIs work normally. So is a line whose *every* stage is shell — `ps aux | grep node` becomes one `sh -c`, byte for byte, which keeps `| head -3` and its early exit behaving like the shell you know. Mixed pipelines stream items through TS land.

**That short-circuit carries shell's exit-code rule.** In an all-shell line the
code is the *last* command's, exactly like a shell without `pipefail`:
`ls /nope | wc -l` exits **0** (`wc` succeeded), while `ls /nope` alone exits 2.
As soon as one crust stage joins the line, every shell stage is run by crust and
a nonzero exit fails the line. If a gate must notice an upstream failure, end the
line on a crust stage (`… | assert (l => …)`) rather than trusting the tail of a
shell pipeline.

**A `|` always splits, so there is no empty stage.** `||` is two pipes, not an
or-operator, and a trailing `|` leaves nothing after the pipe — both used to be
silently accepted, and the trailing one read the whole pipeline into `sh -c ""`,
threw the output away and exited 0. Now both stop the line:

```bash
sh -c 'curl -s "$URL" || echo degraded'   # want or-logic? keep it inside one shell stage
```

    crust: empty stage between pipes: crust splits on `|`, so `||` is an empty stage,
    not an or-operator (`&&` is fine — it contains no pipe). Put the whole shell
    command in one stage instead: sh -c 'a || b'

**Redirects belong to the shell stage.** `<` and `>` are not crust syntax — a
shell stage's text is handed to `sh -c` verbatim, so its redirects are real, and
that is the way to save a pipeline. Any other stage carrying one stops the line
instead of guessing, because what it used to do varied: an HTTP stage dropped it
(request ran, nothing written, exit 0), a lambda compiled it into a regex literal
with invalid flags, and a `crust.fn` received `>` plus the path as arguments.

```bash
range(0, 3) | (x => `v${x}`) | cat > versions.txt   # save: end on a shell stage
read **/*.log | grep ERROR > errors.txt             # save: same, from a file source
lines body.json | POST :3000/users                  # feed in: start from a file source
```

    crust: `> out.json`: crust has no redirect except on a shell stage, whose text
    goes to sh as-is — an http stage would read it as data. to save a pipeline, end
    the line with a shell stage instead: | cat > out.json

The refusal also catches the stage a redirect *hides*: a stage pattern is
matched against the whole text, so `range(1,3) > f` is not a `range` any more to
the lexer, and it used to fall through to `sh -c` — where the answer was
`syntax error near unexpected token \`1,3'` at exit 2, with no way out
mentioned. Same for `capture N > f`, `parallel 5 > f`, `expect 200 > f`,
`stats > f`, `stdin > f`, `load 10s 100/s > f`: crust strips the tail, sees what
the stage really was, and refuses. `grep` is the deliberate exception — a grep
stage's redirect is the shell's and it works, which is why the second line above
is a supported way to save a filtered log.

---

## Shell-line syntax

What you can type at the prompt today.

### Sources

```bash
ls                                # any shell command — source if first stage
range(0, 9)                       # 0..9 inclusive — Pipeline<number>
**/*.ts                           # glob — Pipeline<string> of paths, SORTED
src/*.{ts,tsx}                    # globs support **/*, ?, [abc]
tail app.log                      # last 10 lines, then done — Pipeline<string>
tail -n 100 app.log               # custom line count
tail -F app.log                   # follow mode: stream new lines forever
GET https://api.example.com/  # → Pipeline<Response> (single item)
GET :3000/health --redirect manual   # 3xx yielded as-is — expect 301 can assert it
GET :3000/health                  # localhost shorthand
GET localhost:3000/health         # bare host[:port] — http:// is assumed
GET example.com/status            # …as is a bare hostname
DELETE :3000/things/42            # bodyless verbs open a pipeline too
# POST/PUT/PATCH cannot: they have nothing to send until an item arrives, so
# they need one piped in — `{"name": "Court"} | POST :3000/things`.
# Unknown flags are an ERROR, single-dash included: `-t 2s` is not `--timeout 2s`,
# and a curl-style lowercase `-h` is not `-H`. Only -H, --timeout and
# --redirect are accepted.
read fixtures/*.json              # whole-file contents, ONE item per file
lines app.log                     # one item per LINE — what you usually want
lines **/*.log                    # across every match, sorted
{"name": "Court"}                 # JSON literal — one parsed item (the request body)
procs({web: "bun run dev", api: "bun api.ts"})   # merge long-lived processes
load 30s 100/s                    # paced ticks: 100/s for 30s (load runs)
load 10s 50/s, 30s 200/s          # ramp: comma-separated phases, one stream
stdin                             # piped stdin, line by line (alias: -)
```

`read <path|glob>` yields each matched file's **entire contents** as one item
(vs the TS `read(path)`, which streams lines of a single file). It's the
fixture-folder source: `read fixtures/*.json | POST :3000/users | expect 201`.
Matches are sorted; zero matches is a hard error. Note the plain glob source
(`fixtures/*.json | …`) yields *paths* — `POST` would post the path strings.

A stage starting with `{` or `[` is a **JSON-literal source**: one parsed
item. `$VAR`/`${VAR}` inside it are env-expanded first. The claim is
conditional on being JSON: anything that parses is a literal, whatever it
contains (`{"cmd": "a && b"}` is one), and so is tight text still shaped like an
attempt at one — a quote, colon, comma, or a `$` inside the brackets, as in
`{"n":$N}`, `[1,$N]`, `[$N]`. The shell's own bracket shapes are always
*spaced*: a test is `[ … ]`, a group `{ …; }`. So a bracket followed by a space
is left to sh, in any position — `{ echo a; echo b; } | cat` groups,
`[ -f users.csv ] && echo there` tests — and a tight pattern with no literal
evidence at all (`[abc]*`) stays a glob. Two consequences worth knowing. Shape
must decide the tight cases because `$VAR` expands *after* classification, and a
stage nobody claims falls through to the glob rule, where no matches mean an
empty stream and exit 0 — silence, which is why a typo'd `[1,]` is still a hard
JSON error. And since a spaced head is shell, **write arrays tight**: `[1,$N]`
is the array, `[ $N ]` is a file test.

`GET` has a dual role: as the **first** stage it's a source yielding one
`Response` (fixture asserts); **mid-pipeline** it's a per-item timed request
yielding `{ status, ms, url }` records (load pipelines). See
[Shorthand fixture grammar](#shorthand-fixture-grammar).

`load <dur> <rate>` yields one tick per scheduled slot — durations in
`ms`/`s`/`m`, rates as `N/s` or `N/m` (decimals allowed). Slots are anchored
to absolute times, so pacing doesn't drift, and each phase ends on its
wall-clock regardless of how many ticks got out. When downstream can't keep
up (the `parallel` pool is saturated), stale slots are **skipped, never
burst**, counted, and reported to stderr on drain:

```
load: target 3000 ticks — emitted 2868, dropped 132 (downstream saturated; raise parallel N?), achieved 95.6/s
```

`stats.rps` is always the **measured** rate — crust structurally cannot
report a target rate it didn't sustain (the classic coordinated-omission
trap). Ticks are `{n, phase, scheduledAt, lagMs}` objects, so a body-builder
lambda gets real material: `load 10s 20/s | (t => ({name: "user" + t.n})) |
parallel 8 | POST :3000/users`.

Each wakeup emits **every due slot** (a batch), so the generator itself no
longer caps the rate — 5000/s tick emission is verified in the suite; the
sustained request rate is bounded by downstream (`parallel` pool size ×
service time), not by pacing. A due slot is dropped only when consumer
backpressure let it go stale beyond `maxLagMs` (default 1s; TS API
`load(phases, {maxLagMs})`) or the phase clock ran out — catch-up of due
slots is the schedule, never a burst beyond it. Still single-process CI
smoke-load and soak tooling, not a distributed load rig.

`procs({name: "command", …})` spawns each command and streams
`{ proc, stream, line }` for every stdout/stderr line (plus an `exit`
marker), merged as lines arrive — the "one dev tail" source. Children are
killed when the pipeline ends or crust gets SIGINT/SIGTERM — and at the
REPL, `Ctrl-C` on a running `procs` line delivers exactly that: the whole
process group is torn down (SIGTERM, then SIGKILL for stragglers) and the
prompt comes back.

A spec value can also be an object —
`{cmd, env?, restart?, ready?, live?, after?}`:

```bash
procs({
  db:  {cmd: "docker compose up pg", ready: "port:5432"},
  api: {cmd: "bun api.ts", after: "db", ready: ":3001/health", live: {url: ":3001/health", failures: 3}, restart: {max: 3}},
  web: {cmd: "bun run dev", after: "api", env: {PORT: "3001"}}
})
```

- `env` — extra env for THAT process, merged over the inherited environment.
- `restart: true` — respawn on unexpected exit, with backoff starting at
  250ms and doubling to a 2s cap (a `restarting in Nms` line is emitted on
  the `exit` stream). A **user kill** (Ctrl-C / SIGTERM) never respawns.
  `restart: {max: N}` gives up after N consecutive restarts with a
  `giving up after N restart(s)` line; a stretch of >10s uptime **while
  ready** resets the counter (it guards against crash *loops*, not against
  ever crashing twice; procs without `ready:` count as ready at spawn — a
  proc that hangs un-ready until its ready-timeout kill never resets it).
  With `live:`, the healthy stretch ends when a fatal probe streak **began**,
  not when the kill finally lands — a proc that answers ready and then
  wedges still accrues strikes, so `{max}` trips instead of restarting
  forever. Giving up is a stream line, **not a failure**: after
  `giving up after N restart(s)` the line exits 0, and so does a run whose
  child exited nonzero without `restart:` (its stream simply ends). Gate it
  where CI decides — `procs({api: "bun api.ts", restart: {max: 3}}) | assert (l => !/giving up/.test(l.line))`
  — because supervision stopping is not the same as the pipeline succeeding.
- `ready` — a readiness probe: `":3001/health"` / `"http(s)://…"` (ready =
  any 2xx) or `"port:5432"` (ready = TCP connect succeeds). Long form
  `{url?, port?, timeoutMs?, intervalMs?, probeTimeoutMs?}` (defaults 30s /
  250ms; each probe is capped at `min(intervalMs*4, 2s)` unless
  `probeTimeoutMs` raises it — needed for health endpoints that take >2s to
  first byte). Those keys belong INSIDE the probe object: a `timeoutMs`
  sitting next to `cmd` is ignored without a word, so
  `procs({api: {cmd: "sleep 40", ready: "port:3001", timeoutMs: 1200}})`
  waits the full default 30s. Probe progress is reported on a `ready` stream
  (`ready after 120ms (…)`). On
  timeout, a restartable proc is killed and respawned (readiness is
  re-awaited after every restart); a non-restartable one fails the whole
  pipeline — CI semantics.
- `live` — a liveness probe for the *unhealthy-but-alive* case a readiness
  probe can't see: same target forms as `ready`, long form
  `{url?, port?, intervalMs?, probeTimeoutMs?, failures?, graceMs?}`
  (defaults: 5s interval — liveness polls for the proc's whole life, so the
  cadence is deliberately slower than readiness; 3 consecutive failures;
  `graceMs: 0` delay after ready before the first probe). Use `url` here —
  a `port` probe is only a TCP connect, and a wedged listener still accepts:
  a server answering 503 for four seconds under `live: {port: 3001, failures:
  3}` produced no `probe failed` line at all and the run exited 0. It arms once the
  proc is up (after `ready:`, or at spawn without one) and reports on a
  `live` stream: `probe failed (k/N) (…)`, `recovered after k failed
  probe(s) (…)` when a streak breaks, and `unhealthy after N consecutive
  failed probe(s) (…)` when it doesn't. At that point a restartable proc is
  killed through the normal escalation and respawned (liveness re-arms
  after the next ready); a non-restartable one fails the whole pipeline —
  CI semantics, exactly like a ready-timeout.
- `after` — a name or list of names that must be **ready** before this proc
  spawns (procs without `ready:` count as ready once spawned). Gating is
  one-shot: a dependency restarting later never re-blocks a dependent, but a
  dependency that dies or gives up before ever becoming ready fails the
  pipeline with `dependency "<name>" exited before becoming ready`. Unknown
  names, self-dependencies, and cycles throw before anything spawns.

Children are spawned in their own process group and the whole group is
SIGTERM'd on teardown, escalating to SIGKILL after 3s — grandchildren
(a dev server spawned by `sh -c`, say) don't outlive the pipeline. The same
escalation runs on Ctrl-C and on a ready-timeout kill, so a child that
ignores SIGTERM can't wedge the shutdown or the restart loop.

> **`read` yields files, `lines` yields lines.** They print identically on a
> terminal, so the difference is invisible until a downstream stage sees it:
> `read app.log | filter (l => l.includes('ERR'))` hands the predicate the
> **entire file** as one string, so it matches if *any* line matches. `grep`
> hides this because it splits multi-line items internally — which is why
> `read **/*.log | grep ERROR | filter (…)` works and swapping the last two
> stages silently does not. Use `lines` when you want lines; keep `read` for
> `read fixtures/*.json | POST …`, where whole-file items are the request
> bodies. Bare `lines` mid-pipeline splits whatever is upstream:
> `read f.json | lines`.

### Transforms

```bash
… | grep TODO                              # native line-buffered grep (fancier flags → sh)
… | (line => line.toUpperCase())           # TS lambda (maps every item)
… | filter (line => line.includes('ERR'))  # keep items whose predicate is truthy
… | tr '[:lower:]' '[:upper:]'             # standard pipes work
… | POST :3000/users                       # per-item HTTP POST (body = item)
… | DELETE :3000/users/:id                 # per-item DELETE
… | GET :3000/health                       # per-item timed GET (item = trigger)
… | POST $BASE/api/things -H "authorization: Bearer $TOKEN"   # headers + env vars
```

Three lambda-shaped stages, three different jobs — pick by what a falsy
result should mean:

| Stage | Falsy result means | Empty upstream |
|---|---|---|
| `(x => …)` | nothing special — the value is emitted as-is (a plain lambda **maps**, it never drops) | passes |
| `filter (x => …)` | the item is **dropped** (plain JS truthiness: `0`, `""`, `null`, `undefined` all drop) | passes |
| `assert (x => …)` | the **pipeline fails** naming the item | **fails** |

Async predicates are awaited in all three. A lambda body may `await` directly —
write `(s => JSON.parse(await Bun.file(s).text()))`, no `async` keyword needed:
a body that mentions `await` is compiled as an async arrow.

**Shell stages see `node_modules/.bin` on PATH, npm-run style.** Every
ancestor `node_modules/.bin` of the current directory is prepended
(nearest first) for shell stages, pure shell lines, `logs` shell sources,
and `procs` children — so locally-installed tool binaries work bare:
`… | pino-pretty --colorize`, `… | tsc --noEmit`, no
`node_modules/.bin/` prefix. Computed per spawn, so `cd` is respected.
Same trust model (and same shadowing caveat) as `npm run`/`bun run`: a
project's `node_modules/.bin` entry takes precedence over a system binary
of the same name while you're inside that project. Use an absolute path
when that matters.

**`grep` mid-pipeline is native and line-buffered.** GNU grep block-buffers
~4KB when writing into a pipe, which used to stall `tail -F app.log | grep
ERROR` until enough matches accumulated. The safe subset now runs as a
native stage that emits each match immediately:

```bash
tail -F app.log | grep ERROR               # streams matches as they happen
range(1, 20) | (n => `item-${n}`) | grep 'item-1[0-9]'
… | grep -i error                          # case-insensitive
… | grep -v healthcheck                    # invert
… | grep -F "a.b"                          # fixed string, no regex
```

Native handles `-i`, `-v`, `-F`, `-E` (a no-op — JS regexes are ERE-shaped)
with exactly **one** pattern argument. Matching is per LINE on the same
formatted text a shell grep received: multi-line items (`read` whole-file
contents) are split at their newlines and the matching lines are emitted,
so `read app.log | grep -v ERROR` behaves exactly like the sh pipe did.
> **Exit-code difference worth knowing.** The native stage is a *stream
> filter*: matching nothing yields nothing and the line still exits 0. A stage
> that falls through to `grep(1)` is a real process, and since v0.2 a shell
> stage's nonzero exit becomes the line's exit code — so `… | grep -x nope`
> (unsupported flag → `sh`) exits 1 on no match while `… | grep nope` (native)
> exits 0. Assert on the data if you need a gate: `… | grep ERROR | stats |
> assert (s => s.count === 0)`.

Everything else keeps exact `grep` semantics via `sh`: bare `grep` or
flags with no pattern, combined or unknown flags (`-iv`, `-c`, `--color`),
`-F` together with `-E` (grep's own error), two positionals (that's a file
grep), any `$` in the stage (env expansion is sh's job), and — for regex
patterns (a `-F` literal needs none of this) — backslash escapes, POSIX
classes (`[[:digit:]]`), GNU open intervals (`{,5}`), `(?`-groups, and
anything JS's regex engine rejects (`*.log`). Pure shell lines
(`ps aux | grep node`) and first-stage grep (`grep ERROR app.log`) always
use the system binary, byte-for-byte. Two divergences to know: a quoted
`'a|b'` pattern alternates (ERE) where plain BRE grep matched the literal
`a|b` — write `grep -F 'a|b'` for the literal — and lines containing NUL
bytes are matched and passed through raw where GNU grep would suppress
them with "binary file matches".

`GET` as a transform fires one request per upstream item and yields
`{ status, ms, url }` timing records (bodies are drained, not kept) — pair it
with `parallel` and `stats` for load pipelines.

Every http verb stage accepts repeatable `-H "Key: value"` header flags
(quote them — values may contain spaces and colons). The **whole** raw `-H`
string is `$VAR`/`${VAR}` env-expanded before the `Key: value` split, so one
variable can carry a complete header line (`-H "$AUTH_HEADER"`). URLs are
expanded too, and the `:port/path` localhost shorthand works for **all**
verbs, source or transform.

**The `parallel` modifier puts any http verb in load mode**: output becomes
`{status, ms, url}` timing records, response bodies are drained, and a
network error yields a `status: 0` record instead of killing the run. That
includes `parallel 1 | POST …` — the explicit opt-in for serial-but-timed.
Without `parallel`, non-GET verbs keep yielding real `Response` objects
(`{…} | POST :3000/users | (r => r.json())` still works).

**`--timeout <dur>`** (durations `ms`/`s`/`m`, e.g. `--timeout 2s`) bounds
every request the stage makes — a hung upstream can no longer stall a load
run or a `.pipes` line. On timed stages (GET, any verb under `parallel`) a
timeout yields `{status: 0, timedOut: true, …}` — it shows in the stats
histogram and fails `expect`, and the `timedOut` flag distinguishes it from
a connection refusal. On plain verb stages and source `GET` a timeout fails
the pipeline with `<VERB> <url>: timed out after <ms>ms`. A TS-API
caller-supplied `signal` always wins. This is per-REQUEST, unlike
`test-fixture`/`test-pipes` `--timeout` (integer ms, per fixture/line).
Typo'd `--flags` on http stages are loud errors (they used to be silently
ignored).

**`--redirect <mode>`** controls 3xx handling the way fetch's `redirect`
init does — `follow` (the default, unchanged behaviour), `error` (refuse any
3xx: on plain verb stages and source `GET` the line fails with
`<VERB> <url>: redirect refused (--redirect error)`, so a moved endpoint can
never pass a suite by landing somewhere else; on timed stages it yields a
`{status: 0, redirectRefused: true, …}` record, so a load run reports it
instead of a bare connection-shaped 0), and `manual` (the 3xx `Response` is
yielded as-is, so `expect 301` asserts a redirect exists). This is the same
control a native fixture gets from `input.redirect` — a `.pipes` suite can
now refuse redirects exactly the way a `.crust.ts` fixture always could.
Unknown modes (`--redirect bogus`) are parse errors, not values passed to
fetch.

HTTP transforms auto-set `content-type: application/json` for object items. String items are sent as text. `Buffer`/`Uint8Array` go raw.

### Assertions & concurrency

```bash
range(0, 999) | parallel 50 | GET :3000/health | expect 200 | stats
sql "SELECT count(*)::int AS c FROM users" | assert (r => r.c === 1)
load 60s 25/s | parallel 25 | GET :3000/health | stats --every 5
{"n":"x"} | POST :3000/things | (r => r.json()) | capture THING_ID (t => t.id)
date +%s | capture TS
GET :3000/?t=$TS
```

> **Report availability:** `expect` throws at drain, so an `expect` placed
> before `stats` that fails prevents the summary from ever being emitted
> (the `expect 200 | stats` shape above illustrates syntax, not CI
> reporting). When the summary or report must survive a status failure, put
> `stats` (and `stats --out …`) before the gates and gate status on the
> summary instead — the [CI gates](#ci-gates-thresholds-baselines-exit-codes)
> section below is the primary pattern.

- `parallel N` — sets the fan-out for the NEXT stage (it is a modifier, not a
  buffering stage). It applies to http verbs (load mode — see above), TS
  lambdas, and registered functions (`parallel 4 | sql "…"`); putting it
  before any other stage kind, or leaving it trailing, is a **parse error**
  (it used to be silently ignored). **Results stream in COMPLETION order,
  not input order** — a deliberate contract so downstream windowed stats see
  a live stream instead of a final-millisecond dump. If you need input
  order, sort downstream.
- `expect NNN` / `expect Nxx` — passes items through; when the stream drains,
  fails the pipeline (exit 1) naming the mismatch count if any item's
  `status` didn't match the code or class (`2xx` = 200–299). Items with no
  numeric `status` count as mismatches.
- `assert (x => expr)` — per-item predicate; a **falsy** result fails the
  pipeline naming the item. Unlike a plain lambda (which maps), unlike
  `filter` (which drops), and unlike `expect`, an **empty upstream also
  fails** ("no items reached") — the sql-returned-zero-rows silent pass is
  exactly the trap this closes. Async predicates are awaited, so
  `assert (async s => …)` can read files or hit the DB.
- `capture NAME (fn)` — runs `fn` on each item and writes the result to
  `process.env.NAME` (last item wins; omit the lambda to capture the item
  itself — objects are JSON-stringified). Items pass through unchanged.
  Because crust parses each line right before running it, **every later line
  sees `$NAME`** — in the REPL, in `-c` scripts, and in `.pipes` files. A
  nullish captured value or an empty upstream fails the pipeline
  immediately: a capture that silently captured nothing turns into a
  baffling `""` expansion three lines later. Mind the names: capturing into
  `TOKEN`, `BASE`, or `PATH` overwrites those for the rest of the run.
  `examples/capture.crust` is this section's substitution pattern as a
  runnable file.
- `stats` — consumes the stream and yields one summary: `count`, `wallMs`,
  `rps`, a status histogram, real `p50/p95/p99/meanMs` latency percentiles
  from the timed-request records, and the failure tallies `timedOut` and
  `redirectRefused` — always present (0 on a clean run), so a gate can read
  `s.redirectRefused === 0` without guessing whether the key exists. It
  **reports, it does not gate**: nothing `stats` emits fails the pipeline,
  so a run whose every request was refused prints `{"status":{"0":N}}` and
  still exits 0 unless a gate is present — the gates are the `assert` stages
  after it.
- `stats --every N` — additionally emits a **per-window delta summary** every
  N seconds (`{window: 1, …}`, `{window: 2, …}`) and finishes with one
  cumulative summary tagged `{final: true}`. Windows flush on the item path —
  a fully stalled upstream delays the next window until an item arrives.
  Because `parallel` streams in completion order, a slow request lands in
  the window it *finished* in; `ms` values are true durations, so the
  percentiles stay honest.
- `stats --out results.json` — also writes the run to a versioned JSON
  artifact: `{crustStats: 1, startedAt, urls, summary, windows?}` where
  `summary` is exactly the stdout summary object. The artifact is flushed
  **after every window and before each yield** — write-then-rename
  (`results.json.tmp`, then rename), so a torn write never leaves invalid
  JSON — which is what lets the file survive a downstream gate: it is on
  disk before the summary that trips a failing `assert` is emitted, and the
  file is left behind for CI upload. The path is env-expanded
  (`--out $RUN_DIR/health.json`); only `.json` is supported.

### CI gates: thresholds, baselines, exit codes

`stats` yields plain objects, and `assert` awaits real JS predicates — so
thresholds are just composition, no special syntax. The primary CI pattern is
**report-preserving and status-first**: collect the statistics — and write
the report — before applying any aggregate gate, and gate the status
histogram before judging latency or rate:

```bash
load 30s 100/s | parallel 50 | GET :3000/health | stats --out load/last.json | assert (s => Object.keys(s.status).every(k => k.startsWith("2"))) | assert (s => s.timedOut === 0) | assert (s => s.redirectRefused === 0) | assert (s => s.p95 < 200) | assert (s => s.rps > 80)
```

Chain **one assert per threshold**: the failure message names the exact
predicate and prints the actual summary —
`assert: item 1 failed (s => s.p95 < 200) — got {"count":3000,…,"p95":312.4,…}` —
and the line exits 1, which `crust -c` propagates (it stops at the first
failing line).

Why that shape — the five properties the pattern buys you:

- **`stats` reports, it does not gate.** The summary — the `timedOut` and
  `redirectRefused` tallies included — only describes what happened; nothing
  `stats` emits fails the pipeline, and a run whose every request was refused
  prints `{"status":{"0":N}}` and exits 0 unless a gate is present. The
  counters *report* outcomes; the `assert` stages after `stats` are the only
  thing that fails a run.
- **Latency-only gates are satisfiable by fast 500s.** A mid-pipeline `GET`
  yields a timed `{status, ms, url}` record whether or not `parallel` is
  written, and `stats` builds its percentiles from *every* timed record,
  whatever its status — a 500 in 2ms is under any p95 budget. So the status
  histogram is gated first: a fast error storm passes every latency gate and
  must be stopped by the status one.
- **The report survives a failing gate — `expect` before `stats` does
  not.** With `--out`, the artifact is flushed after every window and before
  each yield (write-then-rename), so it is on disk before the summary that
  trips a failing `assert` is emitted — the file outlives the failure for CI
  upload. The contrast: an `expect` placed *before* `stats` throws at drain,
  before `stats` has consumed anything — a failing expect prevents the
  summary (and any `--out` file) from ever existing. That is why the pattern
  gates status on the summary instead (see the ordering trap at the end of
  this section).
- **"Measured nothing" never passes.** A zero-request run — a glob that
  matched nothing or a filter that dropped everything —
  yields a summary tagged `empty: true`, and `assert` refuses it outright;
  `{count: 0, p95: 0}` used to satisfy `s => s.p95 < 200` and pass a CI gate.
- **`rps` is the ACHIEVED rate, never the target.** `stats.rps` is measured
  from the records that actually passed — crust cannot report a rate it did
  not sustain. When the target was not sustained, the `load` source already
  said so on stderr (`load: target 3000 ticks — emitted 2868, dropped 132
  (downstream saturated; raise parallel N?), achieved 95.6/s`): stale slots
  are skipped, never burst. A drop report means the number under the rate
  gate is the honest one — raise `parallel N` or lower the rate before
  claiming the target was sustained. Drops warn on stderr, do not themselves
  fail the run, and are not a stats-summary field. The example requests 100/s
  but accepts more than 80/s: it can pass with dropped slots.

**What makes a line fail.** As of v0.2 the gate is honest in three more places
that used to exit 0:

| Situation | Exit |
|---|---|
| An `assert` predicate returned falsy, or its upstream was empty | `1` |
| An `expect` found mismatched statuses at drain | `1` |
| A stage's lambda **threw** — including under `parallel N` | `1` |
| `assert` was handed an **empty** `stats` summary (0 items measured) | `1` |
| An http stage got an unknown flag, including single-dash (`-t`, `-h`) | `1` |
| A timed request failed (`--timeout` budget, `--redirect error` refusal) | `0` — it is a **record**; gate it (below) |
| A spawned shell stage exited nonzero (`\| tee bad/path`, `\| false`) | that code |
| A fixture's `output` names an unknown key (`data` misspelled) | `1` |
| Multi-line `-c`: any line fails | that line's code — fail-fast |
| Builtin runners: bad args / no files matched | `2` |

Before v0.2 a lambda that threw under `parallel` was silently dropped — an
entire load run whose handler always threw reported success — and a failing
shell stage mid-pipeline was discarded outright. A child that exits early
after closing the pipe (`\| head -3`) is still exit 0, as it should be.

**Timed failures are records, not exits.** In load mode a request that hits
its `--timeout` budget or refuses a redirect with `--redirect error` does not
kill the run — that is the load-mode contract (network errors behave the same
way): the request yields a `{status: 0, timedOut: true}` /
`{status: 0, redirectRefused: true}` record and `stats` tallies them into the
summary. **Exit 0 alone is never request success in load mode** — gate the
tallies explicitly, either per item or on the summary:

```bash
range(0, 99) | parallel 10 | GET :3000/old --redirect error | expect 200
range(0, 99) | parallel 10 | GET :3000/old --redirect error | stats \
  | assert (s => s.redirectRefused === 0) | assert (s => s.timedOut === 0)
```

The `expect 200` fails because the refusal record's status is 0; the summary
asserts fail on the named tally, so a moved or hanging endpoint cannot pass a
suite by being counted as a silent zero.

**A gate that measured nothing is not a pass.** `stats` over an empty stream
emits `{"count": 0, …, "empty": true}` and `assert` refuses it, because
`{count: 0, p95: 0}` satisfies `s => s.p95 < 200` — so a run that issued zero
requests (a glob that matched nothing or a filter that dropped everything)
used to report success. An unreachable server instead produces `status: 0`
timing records; reject those with a status gate. A bare `… | stats` with no
assertion still prints the tagged summary and exits 0, so exploring stays cheap.

**Percentiles are bucketed, not exact order statistics.** `stats` keeps a fixed
histogram rather than every sample: memory is constant regardless of run length,
`p50/p95/p99` are accurate to within a bucket (0.1ms below 100ms, 1ms below 1s),
and the reported value is the bucket's upper bound — never faster than reality.
`meanMs` and `count` remain exact. Retaining every sample cost ~124MB at 3.6M
requests and made each `--every` window re-sort the cumulative array, which
blocked the load client itself for up to 1.6s per window on a long soak.

**Baselines.** The primary pattern with its p95 threshold swapped for a
baseline read: `--out` writes the current artifact, and an async assert reads
the recorded one back. "Worse than 2× the baseline p95 is a failure" is one
line:

```bash
load 10s 100/s | parallel 50 | GET :3000/health | stats --out load/last.json \
  | assert (s => s.status["200"] === s.count) \
  | assert (async s => { const b = await Bun.file("load/baseline.json").json(); return s.p95 < 2 * b.summary.p95 })
```

**Soak gating with `--every`.** A bare predicate runs against every window
object AND the final summary — fail-fast the moment a window degrades. Guard
with the tag keys to scope it:

```bash
… | stats --every 5 | assert (s => !s.window || s.p95 < 400)   # windows only
… | stats --every 5 | assert (s => !s.final  || s.p95 < 200)   # final only
```

**A guard needs the object it guards.** The plain summary (no `--every`)
carries *neither* key, so `!s.window` is already true and `||` short-circuits:
the threshold never runs and the gate passes anything. Verified —
`range(0,9) | parallel 2 | GET :3000/health | stats | assert (s => !s.window || s.p95 < 0.1)`
exits **0** with p95 at 4.2. Same for `!s.final ||`. Drop the guard when you
drop `--every`; a gate that can never fail is worse than no gate.

**Warmup** is a separate line in the same `-c` script — its summary simply
omits performance thresholds, not request-success checks:

```bash
crust -c 'range(0, 99) | parallel 10 | GET :3000/health --timeout 2s | stats | assert (s => s.status["200"] === s.count)
load 30s 100/s | parallel 50 | GET :3000/health --timeout 2s | stats | assert (s => s.status["200"] === s.count) | assert (s => s.p95 < 200)'
```

Timed network failures are `status: 0` records. The warmup status gate makes
a dead service stop the script; the measured status gate prevents fast
failures from satisfying the latency budget.

**Ordering trap:** in `… | expect 200 | stats | assert (…)`, a failing
`expect` throws at drain — *before* `stats` emits — so you lose the summary:
no percentiles, no histogram, and no `--out` artifact either, because
`stats` never ran. That is the trap the primary pattern above sidesteps —
`stats --out` sits before every gate, so the summary and the report exist
even when the status gate fails. Either gate status inside the predicate
(`s.status["200"] === s.count`) or accept that a hard expect failure hides
the stats.

### Timing a pipeline (`time "label"`)

`time` is a prefix-only decorator — bash-style. Put it before the source and it wraps the whole pipeline, printing elapsed wall time + item count to **stderr** when the iterator drains:

```bash
time "warmup" | range(0, 1000) | GET :3000/health
# stderr → [time] warmup: 412.3ms (1001 items)
```

Quotes (`"` or `'`) are required around the label; data flowing through the pipeline is untouched. The timer fires even if a downstream stage throws (e.g. `expect 500` failure), so you still see how long you got before the break. Only allowed as the first stage — `... | time "x"` is rejected. The matching TS API is `time(label, out?)`.

### Tailing files (`tail` source)

Native `tail` is a first-class crust source — no shell-out to the system `tail` needed when all you want is "last N lines" or `tail -F`-style follow. Same flags as POSIX `tail`, mapped to a `Pipeline<string>`:

```bash
tail app.log                       # last 10 lines, then done
tail -n 100 app.log                # last 100 lines, then done
tail --lines=100 app.log           # same
tail -F app.log                    # last 10 lines, then stream new ones forever
tail -F -n 0 app.log               # follow only — skip the initial cut

# Multiple files: paths and globs are accepted. Lines from all files
# merge into one stream as they arrive (like `tail -f a.log b.log`).
tail a.log b.log                   # explicit list
tail logs/*.log                    # glob expansion
tail -F services/*/access.log     # follow N files at once

# Compose like any other source
tail -F app.log | grep ERROR
tail -F app.log | (l => JSON.parse(l))
tail -F app.log | POST :3000/ingest
tail logs/*.log | grep ERROR > combined.log
```

`-F` follows the file by inode + size. Rotate-and-recreate (logrotate-style) is detected via inode change and the source switches over to the new file automatically. A truncate that shrinks the file below the current offset is also detected and resets the stream. A truncate-and-immediate-overwrite to a size ≥ the prior offset is indistinguishable from an append via `stat` alone, and is treated as an append — matches GNU `tail -F` behavior.

With multiple inputs, each file is tracked independently — every file gets its own inode/size loop, rotation handling, and initial-N-lines cut. Lines yield as they arrive (non-deterministic across files, deterministic within one file). When all paths are non-follow, the source completes once each file is drained.

Unrecognized flags (`-c`, `--pid`, etc.) fall back to the system `tail` via shell, so `tail -c 200 app.log` and `tail --help` still work as expected. Bare `tail` with no path also falls through to shell.

The initial `-n N` cut is a **bounded read**: crust scans backward from the
end of the file in 64KB blocks to find where the last-N-lines window starts
and reads only that window — `tail -n 10` on a multi-GB log reads a few KB,
and `tail -n 0 -F` reads nothing at all before following.

Polling interval is 200ms by default. From the TS API: `tail(paths, { lines, follow, pollMs })` where `paths` is a string or string[] (globs expanded automatically) — see [TypeScript API](#typescript-api).

### Reading piped stdin (`stdin` source)

`stdin` (alias `-`) in source position streams whatever is piped into crust,
line by line — the bridge between any Unix command and the pipeline grammar:

```bash
docker logs -f my-app | crust -c 'stdin | grep ERROR'
docker logs -f my-app | crust -c 'stdin | (l => JSON.parse(l)) | filter (e => e.level >= 40) | (e => e.msg)'
journalctl -f -o json | crust -c 'stdin | (l => JSON.parse(l)) | filter (e => e.PRIORITY <= 3) | (e => e.MESSAGE)'
kubectl get pods -o name | crust -c 'stdin | (p => p.replace("pod/", ""))'
```

A trailing line without a final newline is still emitted — as a full item,
so the printed output gains a terminating `\n` the raw input lacked (items
are lines; byte-exact passthrough is `cat`'s job, not a line pipeline's).
`stdin` is only a source — mid-pipeline it errors.

**The bare-pipe trap:** `cmd | crust` (no `-c`, no script file) treats piped
stdin as **lines to run** — it reads to EOF first, so `docker logs -f app |
crust` would sit forever consuming an endless "script". When the pipe
carries *data*, pass the program via `-c` (or a script file) as above; crust
detects the already-drained pipe and says so instead of hanging. On a TTY
with nothing piped, `stdin` errors immediately.

### Builtins

```bash
# shell
cd <dir>          # cd, cd -, cd ~, cd ~/path
export FOO=bar    # set env var
alias g=git       # define alias (also: alias g='git status')
alias             # list aliases
unalias g
source <file> [args…]   # .ts/.js imported; bash scripts run in a child shell (exported env comes back); anything else line-by-line — [args…] are its $1… only in that form
history           # list this session's lines
jobs [-l] [%N]    # list background jobs — see Job control
fg [%N]           # bring a job to the foreground and wait for it
bg [%N]           # resume a stopped job in the background
exit [code]
help

# tools (each takes its primary argument positionally)
dotenv [<path>]                 # load a .env into the session
test-fixture <glob> [-j N]      # run .crust.ts HTTP fixtures
test-pipes <glob> [-b]          # run .pipes suites
gen-fixtures <spec>             # derive negative-case fixtures from an OpenAPI spec
mock-server <spec> [-p N]       # serve an OpenAPI spec
verify-web-links <url|sitemap>  # crawl a site for broken links, anchors, meta
logs <source>                   # interactive log search over a held stream
skills <list|install>           # install the embedded agent skills
site <build|dev> [configFile]   # native/loaded execute; compiled core/mongo redirect to @lariocpt/crust-site
```

Builtins run in-process. They dispatch when the first token matches a tool
builtin name **and** the line has no *unquoted* pipe (`|`), redirect (`<`, `>`), or
sequencing (`&`, `;`) operator. Quoted ones are fine, which is what makes
`export DB='postgres://h/d?a=1&b=2'` and `alias two='a | b'` work — before the
gate understood quotes, both silently did nothing and exited 0.

A tool builtin carrying a redirect, or appearing anywhere in a shell pipeline,
says so rather than reaching `sh` (`sh: line 1: mock-server: command not found`
read as crust not having the builtin): redirect the whole invocation instead —
`crust -c 'mock-server spec.json' > mock.log`. The same refusal covers every
position, so `mock-server spec.json | grep ok` and `range(0,2) | test-fixture
a.ts` name the builtin instead of exiting 127 — the tools run in-process, so no
shell operator can wrap them; `logs` adds that its filters belong at the `logs>`
prompt. Shell-word builtins (`cd`, `export`, `source`, …) keep sh's meaning
for the operator, and a real binary installed under one of these names is never
shadowed.

Builtin lines accept sh-style trailing comments, same as shell stages:
`dotenv .env.test # matrix run`. Only an unquoted `#` that starts a word
(outside quotes and brackets) begins a comment — `tail file#1.log`,
`grep "#tag"`, and `procs({...})` payloads pass through untouched.

### Environment assignments

A line of pure assignments is session state — what `export` does, without the
word:

```bash
FOO=bar                # persists: the next line expands $FOO
PATH=$PATH:/tmp/bin    # $VAR expands, with sh's quoting rules
TOKEN='$LITERAL'       # '…' protects the $, "…" expands it, \$ escapes one
CFLAGS+=$EXTRA_FLAGS   # += appends to whatever is already there
A=1 B=2                # several on one line
FOO=bar some-command   # NOT this: sh's transient prefix — FOO lives for that command only
```

`FOO=bar` at a crust prompt used to be `sh -c 'FOO=bar'` — a subprocess that
exited **0** and forgot the value on the way out, while `export FOO=bar` worked.
Both spellings now run through one code path, so they cannot disagree, and the
quoting rules are sh's: `'…'` protects, `"…"` expands, and a backslash protects
exactly one character (so `FOO=C:\temp` survives, as it does in sh).

A value that would have to come from a child process is refused instead of
quietly dropped, because the old shape of it ran the command, discarded its
output and exited 0:

```text
SHORT_SHA=$(git rev-parse HEAD)
  → crust: `SHORT_SHA=$(git rev-parse HEAD)`: an assignment sets the session
    environment in-process, so its value cannot come from a command — that
    output would have to cross back out of a child process. Run the command as
    a pipeline stage and capture it instead: <command> | capture SHORT_SHA
```

Quoting does not change it (`FOO="$(date)"` is refused too), and neither does a
pipe inside the substitution or a command after it: what crust refuses is a
`$( … )` in an **assignment value**. Everywhere else the substitution is
sh's and works — `echo "$(date)"` prints the date, and `A=1 sh -c '…$(…)…'`
runs with `A` set for that command only.

`export` keeps the sh spellings: bare `export` and `export -p` list the
environment, and `export A=1 B=2` assigns several. What it no longer does is
ignore a word it did not understand — `export A=1 -p` used to set `A`, print
nothing, and exit 0.

---

## HTTP result shapes

Similar HTTP syntax does NOT guarantee identical result shapes. Which payload
an HTTP stage emits depends on its position and on whether `parallel` puts it
in load mode. This is the canonical table; the skills and the website point
here. (Verified against crust v0.3.5.)

| Execution context | What you get | What you can do with it |
|---|---|---|
| First-stage `GET`/`DELETE` (`GET :3000/x`) | one `Response` | bodies are yours: `(r => r.json())`, `.text()`, `.arrayBuffer()` |
| Mid-pipeline non-GET verb, no `parallel` (`{…} \| POST :3000/x`) | one `Response` per item | same — bodies still parseable |
| Mid-pipeline `GET` — with **or** without `parallel` | `{status, ms, url}` timing records | **no body access** — `.json()` does not exist on these records |
| `parallel N \| <any verb>` | `{status, ms, url}` timing records | same — gate `status` and the failure tallies, never a body |

The mid-pipeline `GET` row is the trap: `GET` mid-pipeline is **always** the
timed path, even at `parallel 1` or with no `parallel` at all — each upstream
item triggers one request and the result is a record, not a `Response`. Only
`POST`/`PUT`/`PATCH`/`DELETE` stay untimed (yielding `Response`s) until
`parallel` promotes them to load mode.

On the timed path:

- **Bodies are drained** after each request (so keep-alive sockets recycle and
  the measured `ms` includes the body). The body is gone — records carry only
  `{status, ms, url}`.
- **Network errors are `{status: 0}` records**, not line failures. A run whose
  every request was refused still exits 0 unless a gate (`expect`, `assert`)
  says otherwise.
- A **`--timeout` budget hit** is a `{status: 0, timedOut: true}` record; a
  **`--redirect error` refusal** is a `{status: 0, redirectRefused: true}`
  record. Both are also tallied by `stats` (`timedOut`/`redirectRefused`,
  always present, 0 on a clean run) — records, not exits; gate them.

On the untimed paths there are no records to carry flags: a network error, a
`--timeout` budget hit, or a `--redirect error` refusal **throws and fails the
line** with a named error.

```crust
GET :3000/users | (r => r.json())
{"name": "Court"} | POST :3000/users | (r => r.json())
range(0, 9) | GET :3000/health | stats
range(0, 9) | parallel 5 | GET :3000/health | expect 200 | stats
```

The third line looks like it fetches ten bodies to summarize; it doesn't — the
mid-pipeline `GET` already reduced each request to a timing record before
`stats` saw it. Never parse a body from a timing record; if you need the body,
use an untimed verb position and parse there.

---

## Shorthand fixture grammar

One shell line can now be a complete HTTP fixture — body, auth header, and
assertion. This is what [test-pipes](#test-pipes) runs from `.pipes` files,
and it works identically at the prompt and in `crust -c`:

```bash
{"name": "Court", "floors": 3} | POST $BASE/api/buildings -H "authorization: Bearer $TOKEN" | assert (r => r.status === 201) | (r => r.json()) | capture BID (b => b.building.id)
GET $BASE/api/buildings/$BID -H "authorization: Bearer $TOKEN" | expect 200
sql "SELECT count(*)::int AS c FROM buildings WHERE name = ?" "Court" | assert (r => r.c === 1)
read fixtures/*.json | POST :3000/users | expect 201
GET :3000/api/buildings -H "authorization: Bearer $TOKEN" | (r => r.json()) | assert (b => b.items.length > 0)
```

The pieces:

- **JSON-literal source** — a stage starting `{`/`[` that is JSON, or still
  looks like someone typing one, parses as JSON and yields one item: the
  request body. Invalid JSON is a **hard error**; it never falls back to
  shell (a typo'd body exec'ing as a command would be baffling). The shell's
  own bracket shapes are always spaced — `{ …; }` groups, `[ … ]` tests — so
  `{ echo a; echo b; } | cat` and `[ -f f ] && echo ok` are shell stages, not
  literal attempts.
- **`-H "Key: value"`** — repeatable header flags on every http verb stage.
- **`--redirect follow|error|manual`** — 3xx handling on every http verb
  stage (fetch's `redirect` init). `error` refuses a redirect so a moved
  endpoint can't pass by landing elsewhere; `manual` yields the 3xx so
  `expect 301` can assert it. Fixtures carry the same option as
  `input.redirect`.
- **`read <path|glob>`** — whole-file contents, one item per matched file
  (sorted; zero matches errors). Gotcha: this shadows POSIX `read <var>` at
  the prompt.
- **`assert (x => expr)`** — falsy fails the pipeline; **empty upstream also
  fails**. `expect NNN` / `expect Nxx` stays the status assertion; `assert`
  is for everything else (DB rows, parsed bodies).
- **`capture NAME (fn)`** — the chaining primitive: write a value from this
  line into `process.env.NAME` so `$NAME` expands on every later line.
  Captures happen at **run** time; `$VAR` expansion happens at **parse**
  time — which is why chaining works *across* lines but never within one.
- **`:port/path`** — localhost shorthand, all verbs, source or transform.
- **GET dual role** — first stage: one `Response` item (fixture asserts);
  mid-pipeline: per-item timed `{status, ms, url}` records (load).

### Where `$VAR` expands

`$VAR` / `${VAR}` come from `process.env`; missing vars become the empty
string. Expansion is **opt-in per position** — crust expands exactly:

| Position | Expanded? |
|---|---|
| URLs (all http verbs) | yes |
| `-H` header strings (name and value) | yes — one `$VAR` can hold the whole header line |
| JSON-literal sources | yes |
| `stats --out` paths | yes |
| Registered-fn args (`sql "…" "$RUN_ID"`) | yes — including script positionals ([Script arguments](#script-arguments)), so a SQL query's `$1` is the script's, and the bound-parameter placeholder is `?` |
| Tool-builtin args (`mock-server --proxy $UP`, `test-fixture --target $DIR/*.crust.ts`) | yes — expanded after quote-aware splitting, so a var holding spaces stays one argument |
| Assignment values (`FOO=$BAR`, `export FOO=$BAR`) | yes — `'…'` protects the `$`, `"…"` expands it, `\$` escapes one |
| Lambda / `assert` / `capture` bodies | **no** — they're JS; use `process.env.TOKEN` |
| Shell stages | untouched — `sh` does its own expansion |

Everywhere crust expands, `${NAME:-default}` works with POSIX `:-`
semantics: the default is used when the var is unset **or** empty — so
`GET ${CRUST_BASE_URL:-http://localhost:3001}/api/health` runs against
localhost until CI exports the real target. (`logs` takes its source spec
verbatim and stays unexpanded.)

---

## TypeScript API

The full pipeline surface is globals **wherever crust starts its runtime**: every
crust line (`-c`, REPL, stdin, `.crust` files), `~/.config/crust/init.ts`, and any
`.ts`/`.js` file crust imports (`source file.ts`). A file run by plain `bun
script.ts` never starts crust, so it gets none of them — import what you need
from the modules below instead. Crust exposes these as globals when it starts up:

```ts
Pipeline             // class — the unified stream abstraction
range(start, end)    // source
glob(pattern)        // source
read(path)           // source — Pipeline<string> of lines
readLines(pattern)   // source — lines across every match (the shell's `lines`)
readAll(pattern)     // source — whole-file contents, one item per matched file
                     // (the shell line's `read <glob>`)
tail(paths, opts?)   // source — string | string[]; globs expanded; multi-file merges
procs(spec)          // source — merged child-process streams (the shell's `procs`)
GET(url, opts?)      // source
POST(url, opts?)     // transform: Pipeline<T> → Pipeline<Response>
PUT, PATCH, DELETE   // same shape as POST
expectStage(matcher) // transform — fails the pipeline on mismatch
parallel(n, fn)      // transform — N concurrent workers, COMPLETION order
load(phases, opts?)  // source — paced LoadTick stream (the shell's `load`)
timedGet(url, opts?)          // per-item fn — timed GET → {status, ms, url}
timedHttpItem(m, url, opts?)  // per-item fn — timed any-verb, body = item
statsStage(everySec?, out?)   // transform — the shell's `stats`
captureEnv(name, fn?)         // transform — the shell's `capture`
$                    // Bun's tagged-template shell (`Bun.$`)
```

`tail(paths, opts?)` accepts a single path, an array, or a glob pattern (or a mix). Options: `lines` (default `10`, set `0` to skip the initial cut), `follow` (default `false`), `pollMs` (default `200`). With `follow: true`, the stream never ends until the consumer stops iterating — handle that explicitly with `break`, `.lines()`, or by tying the iteration to an `AbortController`.

```ts
// Last 50 lines of a log, ship to S3
await tail("application.log", { lines: 50 })
  .pipe(POST("https://logs.example.com/ingest"))
  .collect();

// Follow a log forever, alert on ERROR lines
for await (const line of tail("application.log", { follow: true }).lines()) {
  if (line.includes("ERROR")) await notifyPager(line);
}

// Tail every service's access log into one stream
for await (const line of tail("services/*/access.log", { follow: true }).lines()) {
  if (/5\d\d/.test(line)) await notifyPager(line);
}

// Explicit list — same semantics as the glob form
await tail(["api.log", "worker.log", "scheduler.log"], { lines: 100 })
  .filter((l) => l.includes("ERROR"))
  .to(write("errors.log"));
```

And these sinks are imported directly (`from "crust/sinks"` once published; today: `from "../src/sinks"` if you're hacking on the repo):

```ts
write(path)          // sink — line-per-item to disk
dest(dir)            // sink — vinyl-ish {path, contents} items to a dir
```

(The old `stats()` sink is gone — it reported fabricated zero percentiles.
Use `statsStage()` in a `.pipe()` chain instead:
`load([{durMs: 10_000, rps: 100}]).pipe(parallel(50, timedGet(url))).pipe(statsStage())`.)

### Pipeline methods

```ts
Pipeline.of(arr | asyncIterable | ReadableStream)   // construction

pipeline
  .pipe(stage)            // stage: fn(x)=>U | Pipeline | async iterable | PipelineStage
  .map(fn)                // per-item, async ok
  .filter(fn)
  .reduce(fn, init)       // terminal → Promise<A>
  .collect()              // terminal → Promise<T[]>
  .text()                 // terminal → Promise<string> (joined with \n)
  .lines()                // AsyncIterable<T> — for await
  .json<U>()              // terminal → Promise<U>
  .to(sink)               // terminal → calls sink(this)
```

### A few one-liners

```ts
// Range + parallel HTTP
await range(0, 99)
  .pipe(parallel(10, async i => fetch(`http://localhost:3000/items/${i}`)))
  .pipe(expectStage(200))
  .to(stats());

// Fixture loop
await glob("fixtures/*.json")
  .pipe(async path => Bun.file(path).text())
  .pipe(POST("http://localhost:3000/users"))
  .pipe(expectStage(201))
  .collect();

// Mixed shell + TS
await Pipeline.of(["alpha", "bravo", "charlie"])
  .pipe(s => s.toUpperCase())
  .to(write("/tmp/upper.txt"));
```

### `expectStage` matchers

```ts
expectStage(200)                        // exact status
expectStage("2xx")                      // class — "2xx", "3xx", "4xx", "5xx"
expectStage((item) => item.status < 300) // custom predicate

// On mismatch, the pipeline rejects with ExpectError{ item, index, matcher }.
```

### Why `expectStage` and not `expect`

The TS-test ecosystem owns the name `expect`. Crust exports the API name as `expectStage` to avoid collisions when you `import { expect as expectStage }` in test files. From the shell line it's just `expect 201`.

---

## Builtins

| Builtin | Behaviour |
|---|---|
| `cd [dir]` | `process.chdir`. `cd -` returns to `OLDPWD`. `~` expands to `$HOME`. |
| `export KEY=value` | Sets `process.env[KEY]`. Multiple `KEY=value` pairs accepted; bare `export` and `export -p` list. A bare `FOO=value` line does the same thing without the word — see [Environment assignments](#environment-assignments). |
| `alias name='cmd'` | Adds an alias. Bare `alias` lists. Quotes optional. Expands at the head of **every stage**, so `range(0,99) \| parallel 50 \| hc` resolves `hc`. Single pass — an expansion is not rescanned, so `alias ls='ls -la'` terminates. |
| `unalias name` | Removes an alias. |
| `source file` | `.ts`/`.js`/`.mjs` dynamically imported. A `.sh`/`.bash`/`.zsh` file (or one whose first line is a `#!` shebang naming a shell) runs **once in a child shell**: its exported `KEY=value` delta comes back into the session, its exit code is the line's, its side effects are real — but unsets don't propagate and its cwd never comes back. Anything else runs line-by-line through the crust parser **in this session** — aliases, `export`s, and `capture`s persist. An unmarked file that looks like multi-line shell — or simply doesn't parse as crust — is refused outright, never half-run. The `[args…]` bind as the file's `$1…` (with `$0` its own path) in the line-by-line form only, and the caller's positionals are restored when it ends; the shell form's child shell's `$1…` are its own, so it never receives them. |
| `history` | Numbered list of this session's lines. Persistent at `~/.local/share/crust/history`. |
| `dotenv [<path>] [-a]` | Loads `.env` files into the session. Tracks history, supports `dotenv status` and `dotenv clear`. See [dotenv](#dotenv). |
| `test-fixture <glob> [-o p] [-j N] [-n N] [-t ms] [-b]` | Runs `.crust.ts` HTTP fixtures. One target per call — several sets need a brace glob (`'{a,b}/*.crust.ts'`). See [test-fixture](#test-fixture). |
| `test-pipes <glob> [-o <path>] [-b] [-t ms] [-s m]` | Runs `.pipes` files — one shorthand fixture pipeline per line. See [test-pipes](#test-pipes). |
| `gen-fixtures <spec> [-o d] [-s m] [--no-flows]` | Generates negative-case `.crust.ts` fixtures and CRUD flow `.pipes` suites from an OpenAPI spec. See [gen-fixtures](#gen-fixtures). |
| `mock-server <spec> [-p N] [-b addr] [--stateful] [--state <path\|url>] [--seed <file>] [--validate] [--strict] [--proxy <upstream> [--proxy-timeout ms] [--report path]]` | Boots a `Bun.serve` instance that mocks every operation in an OpenAPI 3.x spec; `--stateful` adds a CRUD layer, `--state` persists it to sqlite/postgres, `--seed` inserts boot data, `--validate` rejects spec-violating requests with 422, `--strict` also enforces literal `additionalProperties: false`, `--proxy` turns it into a validation proxy in front of a real upstream. See [mock-server](#mock-server). |
| `verify-web-links <url\|sitemap> [-c N] [-t ms] [--fixtures g] [--exclude s]` | Crawls a site from its sitemap (or auto-discovers one from a base URL), verifying every link, anchor and redirect, and diffs Open Graph/meta tags against fixtures. See [verify-web-links](#verify-web-links). |
| `skills <list\|install> [-g] [-f] [--all] [--select a,b]` | Claude agent skills shipped in the binary. `install` on a terminal asks which ones per scope. See [Agent skills](#agent-skills). |
| `site <build\|dev> [configFile]` | Native/loaded execute the selected `@lariocpt/crust-site`; compiled core/mongo redirect with nonzero exit. Config defaults to `./site.config.ts`. See [site](#site) for strict project-first selection. |
| `logs [--buffer N] <source>` | Interactive log searcher: holds a `tail -F`/`procs(...)`/shell-command stream, buffers the last N items, and every typed line is a pipeline fragment run over the buffer then live. See [logs](#logs--interactive-log-searching). |
| `exit [code]` | Exits crust with optional code (default 0). |
| `help` | Lists builtins. |

### Agent skills

Crust ships Claude-agent skills — SKILL.md guides that teach a coding agent
how to drive crust's pipelines, tests, mocks, load runs, and process
tooling. They're embedded in the binary and installed per project:

```bash
crust skills list                       # what's embedded, with descriptions
crust skills install                    # on a terminal: pick; anywhere else: all of them
crust skills install --all              # no menu — everything
crust skills install --select crust-cli,crust-logs
crust skills install --global           # target ~/.agents/skills/ instead of ./.agents/
crust skills install --force            # overwrite locally-edited copies, and turn a
                                        # real .claude/skills/<name> directory into a link
```

Each skill is written **once**, to `.agents/skills/<name>/` — the cross-client
directory Codex, Cursor and OpenCode all read — and then linked into
`.claude/skills/<name>` as `../../.agents/skills/<name>`, because Claude Code is
the one mainstream host that does not read the standard path. One file, not four
copies: edit it in either path and every host sees the same edit. Re-running the
same command also reconciles links, so an install made by an older crust is
upgraded in place.

What happens to `.claude/skills/<name>`:

| State there | Result |
|---|---|
| absent, or a link crust wrote | created / refreshed — the summary reports `linked 9 into …/.claude/skills for Claude Code` |
| a **real directory** crust did not write | left untouched and listed on stderr; `--force` is what consents to replacing it with a link |
| a link pointing somewhere else | left alone **even with** `--force`, and reported |
| symlinks unsupported (some Windows setups) | falls back to a copy, and says so |

A compat problem never fails the install: the canonical file under
`.agents/skills` is written first, so the worst case costs Claude Code's
discovery of that one skill, not the skill itself.

On a terminal, `install` opens a menu instead of writing everything: one row
per skill with its status **in the target you are about to write to**
(`not installed`, `current`, `EDITED locally`), pre-checked to install
everything that is not already current there.

| Key | |
|---|---|
| `↑` `↓` `j` `k` | move |
| `space` `x` | toggle this skill |
| `a` | all / none |
| `g` | switch target: this project ⇄ `~/.agents/skills` — statuses and the `.claude/skills` links follow the target |
| `f` | toggle overwriting skills you have edited |
| `enter` | install the selection |
| `q` `n` `Ctrl-C` | quit without writing |

Statuses matter per scope, so switching target with `g` recomputes them: a
skill that is current in your project may be missing from `~/.agents/skills`,
and the menu shows the status of the place it would actually be written.

Cancel exits `0` — declining is not a failure — as does an empty selection.
Install is idempotent; a file you've edited locally is refused with exit `1`
without `--force`, which the menu exposes per-skill as `EDITED locally` and
globally as the `f` toggle. An unknown `--select` name exits `2` and lists the
valid ones. Every example line inside the skills is checked against the live
grammar by the test suite, so they can't silently rot.

When crust is installed from npm, `npm install` asks once whether to install the
skills — never on CI, never with a piped stdout, never into `node_modules`, and
not when `crust-*` skills already sit under `.agents/skills` **or** the older
`.claude/skills` (an install from before the layout change counts as installed).
Say no and nothing is written. `CRUST_NO_SKILLS=1` stops the question
permanently; `npm install --ignore-scripts` skips the launcher hook outright.

### dotenv

Loads a `.env` file into the live shell session (mutates `process.env`, which is what `Bun.env` reflects). Mode `overwrite` (default) replaces existing values; `--append` keeps any value that's already set.

```bash
dotenv                           # load ./.env, overwrite mode
dotenv --config .env.local       # load a custom file
dotenv --config .env.local --append
dotenv status                    # show load history + which keys came from where
dotenv clear                     # restore process.env to the pre-first-load snapshot
```

The prompt shows `[env: N]` after `N` successful loads. Cleared when you run `dotenv clear`. Snapshot is taken lazily on the first ever load; subsequent loads do not re-snapshot, so `clear` always restores back to pristine state.

Supported `.env` syntax: `KEY=value`, `KEY="quoted value"`, `KEY='single quoted'`, leading `export` prefix, `#` comments (whole-line and trailing on unquoted values). Multi-line quoted values and `$FOO` interpolation are not supported in v0.2.

### test-fixture

Runs `.crust.ts` fixture files against an HTTP service. **One target per call** — a file or a glob; to cover several sets at once use a brace glob (`test-fixture '{unit,e2e}/*.crust.ts'`), and a second target is refused with exit 2 naming exactly that. Each file is a normal TypeScript module that default-exports a fixture (or array of fixtures) with `input` and `output` objects. Fields can be values *or* zero-argument functions (resolved + awaited at run time). In `output`, a function with at least one parameter is treated as a predicate matcher over the actual value.

**Arity decides meaning in `output`, so watch it.** A function taking no
arguments is a *thunk* supplying the expected value; a function taking one or
more is a *predicate* over the actual value:

```ts
output: {
  data: (d) => d.id === 42,   // predicate — receives the body
  data: () => ({ id: 42 }),   // thunk — the expected body IS { id: 42 }
}
```

The trap is `data: () => true`, which reads like "any value here" but means "the
body must equal `true`". That is now a hard error naming the fix rather than a
silent mis-comparison — it used to fail with a diff that explained nothing, or,
if the body really was `true`, pass for the wrong reason. Write `(v) => true`
for a predicate, or `true` for the literal.

**`output.schema`**: give it a JSON Schema and the response body must
conform. Violations fail the fixture with per-field pointer paths
(`output.data/items/0/name — minLength: …`). The schema must be inline —
the runner has no spec to resolve references against, so a `$ref` anywhere
in it is a loud error (the fixture reports `output.schema contains a
$ref … — inline it`) rather than a silently-passing no-op.
Reference checks descend into schema maps even when a property or definition
is named `default`, `enum`, `const`, `example`, or `examples`. Those names
are not data at a map-entry position. Actual values of those keywords in a
schema remain data: a literal object containing a `$ref` key there is allowed.
The validator is the mock-server's subset walker, so its never-invent-a-violation rule
applies (unknown keywords pass). It runs in **strict** mode (new in 0.4.2), unlike the mock
server: a literal `additionalProperties: false` in the schema is enforced,
because this is an assertion you wrote, not live traffic being judged — a
server that returns a field your schema forbids fails the fixture with
`output.data/<key> — additionalProperties: unexpected property '<key>'`. A
schema that does not declare the keyword is unaffected, and composed nodes
(`allOf`/`oneOf`/`anyOf`) stay exempt, exactly as under the mock's `--strict`.
Functions inside a schema object are never
invoked. `gen-fixtures` emits this key automatically (pre-dereferenced) for
any case whose expected status documents a response schema.

**Setup context flows into the request** — `setup()`'s return value is
passed to `input`/`output` when they are functions of one argument, to unary
`input` FIELD functions, and to every matcher as its second argument.
**Matchers may be async** — the runner awaits Promise-returning predicates
(a DB side-effect assertion is one `await` away).

```ts
export default {
  name: "signup lands a users row",
  setup: () => ({ email: `u-${crypto.randomUUID()}@t.dev` }),
  input: (ctx) => ({
    url: "http://localhost:3000/signup",
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: ctx.email, password: "pw-123456" }),
  }),
  output: {
    status: 201,
    data: async (d, ctx) => (await db.userByEmail(ctx.email)) !== null,
  },
  teardown: (ctx) => db.deleteByEmail(ctx.email),
};
```

```bash
test-fixture --target fixtures/*.crust.ts
test-fixture --target fixtures/users.crust.ts --out report.md
test-fixture --target 'fixtures/**/*.crust.ts' --threads 8 --out report.json
test-fixture --target fixtures/users.crust.ts --count 1000 --threads 32   # stress
test-fixture --target 'gen/*.gen.crust.ts' --threads 8 --timeout 5000 --bail
test-fixture --target 'fixtures/**/*.crust.ts' --out report.xml   # JUnit for CI
```

- `--timeout <ms>` — fail any fixture whose request runs longer. A fixture's
  own `input.signal` wins; `--timeout` only fills the gap.
- **`input.redirect`** — the fixture's own `redirect` field (`follow`,
  `error`, `manual`) reaches fetch like any other `RequestInit` field, and is
  the fixture-side twin of the http stage's `--redirect`. `error` fails the
  fixture with the field named (a moved endpoint cannot pass by landing
  elsewhere); `manual` records the 3xx so `output.status: 301` asserts it.
  Any other value is a loud fixture error, not a fetch mystery.
- `--bail` — stop **starting** new fixtures after the first fail/error;
  in-flight fixtures finish and are reported.

> **Teardown isolation.** Under `--threads`/`--count`, many fixtures are
> mid-flight at once. A `teardown` must touch ONLY what its own `ctx`
> created — a "global cleanup" sweep (`DELETE FROM users`, truncate-all)
> shreds every other fixture still running. If you need a full reset, do it
> once outside the runner, not per-fixture.

**Teardown failures fail the run.** Cleanup is awaited and included in the
fixture duration. If it throws, an otherwise passing fixture becomes an
error; existing assertion failures or setup/request errors are preserved
alongside `teardown threw: …`. Text, JSON, Markdown, and JUnit reports carry
the cleanup error, the CLI exits 1, and `--bail` stops scheduling new work.

**Module resolution depends on the distribution.** With
`@lariocpt/crust-bun` (or a source run), user `.crust.ts` fixtures, setup
modules, and `init.ts` resolve installed packages from their own locations,
including packages with transitive imports. The packed-distribution tests
exercise both fixture and config imports outside the checkout.

The AOT-compiled binaries retain a stricter limit: dependency-free external
packages have worked (measured 2026-10-30), but packages with dependencies of
their own do not reliably resolve. Re-measured 2026-11-12: a user module
importing `mongodb` fails on its `bson` dependency even with the package
installed beside it. Do not rely on arbitrary external npm imports under the
binary; use the Bun-native distribution when your fixtures need them, or the
`@lariocpt/crust-mongo` binary for its statically bundled MongoDB driver.
Neither clean distribution brings a runtime dependency set: install user
imports where the user module lives. Bun builtins (`Bun.SQL`, `Bun.file`) need
no package install and work in either distribution.

Example fixture:

```ts
// fixtures/users.crust.ts
// Public demo endpoint. Authenticated fixtures obtain approved context in setup().
export default {
  name: "GET /users/42 returns Lario",
  input: {
    method: "GET",
    url: "http://localhost:3000/users/42",
  },
  output: {
    status: 200,
    data: { id: 42, name: "Lario" },
    headers: { "content-type": (v: string) => v.startsWith("application/json") },
  },
};
```

Report formats are picked from `--out`'s extension: `.json`, `.md`, `.xml` (JUnit), anything else is plain text. With no `--out`, prints a colored, folder-grouped summary to stdout. Exit codes: `0` all pass, `1` any failure/error, `2` no files matched or bad args.

The JUnit report maps one `<testsuite>` per fixture file and one `<testcase>`
per run — under `--count N`, each iteration is its own testcase (`name #3`),
so CI points at the exact failing iteration; the stress percentile table
rides along as the suite's `<system-out>`. Failures carry the first mismatch
as the `message` and every mismatch in the body.

The runner is part of the crust binary and runs in-process — measured faster (~22ms to first work) than the standalone AOT runner binary crust used to build for this (exec'ing a second ~90MB image cost more than the import it saved), so that artifact is gone.

### test-pipes

Runs `.pipes` files: **one shorthand fixture pipeline per line** (the
[shorthand grammar](#shorthand-fixture-grammar)). `#` comments and blank
lines are skipped. Lines run **sequentially per file, in order** — on
purpose, because shorthand suites interleave requests with `sql`/`assert`
lines about what the previous line did.

```bash
test-pipes --target smoke.pipes
test-pipes --target 'tests/**/*.pipes' --bail --timeout 5000
test-pipes --target smoke.pipes --setup ./seed.ts
test-pipes --target 'tests/**/*.pipes' --out report.xml   # JUnit for CI
```

```bash
# smoke.pipes — a whole CRUD suite with request chaining, no framework
{"name": "Court", "floors": 3} | POST $BASE/api/buildings -H "authorization: Bearer $TOKEN" | assert (r => r.status === 201) | (r => r.json()) | capture BID (b => b.building.id)
GET $BASE/api/buildings/$BID -H "authorization: Bearer $TOKEN" | expect 200
sql "SELECT count(*)::int AS c FROM buildings WHERE name = 'Court'" | assert (r => r.c === 1)
DELETE $BASE/api/buildings/$BID -H "authorization: Bearer $TOKEN" | expect 204
GET $BASE/api/buildings/$BID -H "authorization: Bearer $TOKEN" | expect 404
```

**Chaining.** `capture NAME (fn)` on line N makes `$NAME` expand on every
later line of the same file — ids, tokens, anything a response yields. This
works because each line is parsed (and env-expanded) right before it runs.
Captures require the sequential-per-file execution model; that's a contract,
not an accident.

Flags: `--bail` stops at the first failing line (across files); `--timeout
<ms>` fails any line that runs longer; `--out <path>` writes the report to a
file instead of stdout — `.json` for the raw report, `.xml` for JUnit (one
`<testsuite>` per `.pipes` file, one `<testcase>` per line).

**Setup module.** Before a file runs, its setup module is imported and its
**default export awaited**: explicit `--setup <module>`, else a sibling
`<name>.setup.ts` next to the `.pipes` file. Setup seeds `process.env` —
that's how lines get their `$BASE`/`$TOKEN` values:

```ts
// smoke.setup.ts
export default async () => {
  process.env.BASE = "http://localhost:3000";
  process.env.TOKEN = await loginAndGetToken();
};
```

Each file gets a fresh, hermetic pipeline context: builtin fns (`sql`, …)
registered, but no `init.ts` and no shared alias state — and `process.env`
is **snapshotted before setup and restored when the file finishes**, so
setup vars and captures never leak across files or into your interactive
session. A `.pipes` file must behave the same on every machine. Exit codes:
`0` all lines pass, `1` any fail, `2` no files matched / bad args.

### What evidence does your test produce?

Label the tier of evidence a fixture actually produces — in the test name
or a comment — so a green run can never imply DB-level proof it never
produced (taxonomy new in 0.3.6). Three tiers:

**Tier 1 — snapshot / contract verification.** The response is compared
against a declared case plus a supplied snapshot; `setup()` prepares
REQUEST CONTEXT (url, headers, expected values), not state. Honest
naming rule: do not call such a fixture "seeded" or "integration" when
nothing is seeded or verified at the data layer — name the evidence the
test actually produces. The check is valuable for what it proves (the
contract shape against a declared oracle), not for what it doesn't.

**Tier 2 — DB-verified flow.** The full chain: seed → verify the seed →
call the API → query the DB → compare the response against the LIVE
query result. The native shape is a `.pipes` suite chaining `capture`
and `sql` (`$RUN_ID` is unique per run, set by the setup module):

```crust
{"email": "u-$RUN_ID@t.dev"} | POST $BASE/api/users -H "authorization: Bearer $TOKEN" | assert (r => r.status === 201) | (r => r.json()) | capture UID (u => u.id)
sql "SELECT email FROM users WHERE id = '$UID'" | assert (r => r.email === "u-$RUN_ID@t.dev")
```

The first line seeds through the API and verifies the seed (status +
captured identity); the second queries the live database by the id this
run created and compares against the value the response carried. A
`.crust.ts` fixture has the same shape: `setup()` seeds, an async
matcher re-queries — the signup example above is exactly that. Three
requirements the tier must carry: **run-owned data** (unique per run —
never shared mutable state); **explicit identity matching** (query by
the id you captured — never match an unrelated record); and
**failure-path cleanup defined BEFORE writes are introduced** — a later
cleanup line is happy-path only, because fail-fast skips it; guaranteed
teardown is `crust.onExit` ([Lifecycle hooks](#lifecycle-hooks),
test-pinned by `tests/onexit.test.ts`).

**Tier 3 — demo / quickstart.** A disposable local resource with
ordinary CRUD — the built-in [mock-server](#mock-server) is the native
fit — isolates "how little glue does crust need" from
application-specific safeguards (graph resolution, provisioning denial,
identity-sensitive stores). Application safeguards belong in a separate
approved fixture, never silently folded into a demo.

Cross-cutting, at every tier: label the tier so a green run cannot
imply DB-level proof it never produced; approval, redirect, and
transport safeguards stay in place regardless of tier; and an
attestation in setup code (a flag asserting IAM/graph/provisioning
policy) is a DECLARATION, not verification of the backend's actual
configuration — say so in the fixture.

### gen-fixtures

Derives **supported negative-case fixtures** from an OpenAPI 3.x spec (Swagger
2.0 is auto-converted), subject to documented/configured expectations and
usable request prerequisites. Unsupported operations and skipped cases are
disclosed; this is not complete API coverage. Output is one `<tag>.gen.crust.ts` per OpenAPI tag in
`--out` (the directory is **deleted and recreated** every run — never edit
generated files), runnable by [test-fixture](#test-fixture). The emitted
style follows the receiving project's own formatter: the nearest `biome.json`
on the chain up from `--out`, falling back to the chain up from the working
directory when the out tree is not inside the project. From that one file
crust resolves the whole style biome would apply to the TypeScript it writes
— a `javascript.formatter` layer applied over a top-level `formatter`, with
every absent key filled with biome's own default: `indentStyle` (a tab, or
`indentWidth` spaces — default space/2), `lineWidth` wrapping (default 80),
`quoteStyle` (default double, with biome's escape-minimising flip for strings
full of the other quote), and the order of imported names — biome 2.x's
`organizeImports` assist is ON by default, so names come out in the natural
order the assist sorts with, and only an explicit `"off"` or
`assist.enabled: false` keeps the historical code-point sort. A value biome
itself rejects is treated as absent. This is what makes a biome pre-commit
hook — or a post-generation `biome check --write` — a no-op over the matrix
instead of a whole-matrix rewrite on every regeneration. No `biome.json` on
either walk keeps crust's historical 2-space form byte for byte (zero
behaviour change for non-biome repos); a non-default indent is disclosed on
stdout, naming the config; and a config that is not valid JSON is reported
and treated as absent, since a broken formatter must never fail a generation.

Generated cases are candidates until a human has reviewed them against the
contract: work through the [contract-review checklist](CONTRACT-REVIEW.md)
before running anything the generator produced.

```bash
gen-fixtures --swagger ./openapi.json --out tests/gen --setup ./tests/gen-setup.ts
test-fixture --target 'tests/gen/*.gen.crust.ts' --threads 8
test-pipes --target tests/gen/flows/flows.gen.pipes   # generated CRUD flows
```

**`gen-manifest.json` — the review artifact (new in 0.3.6).** The last write of every
successful generation is `gen-manifest.json` inside `--out`: every generated
case with its expectation's PROVENANCE — `contract:paths.<path>.<method>.responses.<code>`
when the spec documents that status for the operation (every case family
today is gated on a documented response; crust never assumes a status the
contract is silent on), `convention:<name>` if a status were ever assumed by
rule rather than read from the spec, `configured:<setup-module>` when a
reviewed `expectations` override in the setup module supplied a status the
spec leaves silent (a documented status always wins over a configured one) —
plus every skip (dropped cases, skipped
flows, `flowOverrides.skip`) with the same reason stdout shows, and every
unsupported operation with what crust could not derive. Prerequisites are
NAMES (`auth`, `scope:member`, `resource:<param>`, `query:<name>`), never runtime values from your
setup module. The file is deterministic — no timestamps; the spec is
identified by a sha256 of its content — so the same spec + crust version
regenerate it byte-identically, and it states its own limit in every copy:
it records generation only, nothing in it was executed or verified. It lives
inside `--out`, so the directory wipe takes it with it, and a failed
generation never leaves one behind.

Derived cases:

- **401** when the operation documents 401 and its effective security requires
  authentication. Operation security overrides root security; `[]` or any
  anonymous `{}` alternative suppresses this case. Only when security is
  absent does the legacy `/not authenticated|log in/i` description heuristic
  apply, avoiding bad-credentials cases on public login endpoints.
- **403** for scope-gated ops that document 403 (an authenticated outsider
  with no membership in the scope).
- **404** for non-scope-gated ops with path params that document 404 (an
  authorised caller requests a random uuid).
- **400 per request-body field**: required field missing, wrong JSON type,
  enum violation — asserting the canonical
  `{ error, code: "validation", fieldErrors }` body. Perturbations are
  applied to a **schema-valid base body** (with format-aware synthesis:
  emails, uuids, dates, and values built from the field's own `pattern` — classes, quantifiers and
  groups, each verified against the regex before it is used), so exactly one thing
  is wrong per case — and each mutated body is **proven** (new in 0.4.2) to violate the schema at
  the field the case names before the case is emitted. A mutation proven still-valid
  is dropped with a notice, because emitting it would assert `400` against a server
  that correctly answers `200`: an enum containing the sentinel crust injects, a
  `pattern: "^.*$"` that matches the pattern sentinel, and `minimum: 1e20` where
  `minimum - 1` rounds straight back to the minimum all used to ship as false tests.
  A rejection that is proven only at the object — a union branch that demands the
  field — keeps its status assertion and gives up the location it cannot earn.
  On an **item path** (`PUT /items/{id}`) the matrix needs a resource that exists;
  without `resolveKnownPath` in the setup module these cases are skipped with a
  notice rather than pointed at a random uuid a correct server answers `404`.
  The proof layer honors `contains` cardinality: the default minimum is one match,
  `minContains: 0` permits none, and `maxContains` caps the count. Unknown candidates
  make the count inconclusive only when they could change whether a bound holds.
  These checks also apply to merged CRUD create overrides, so an empty array is not
  rejected merely because `contains` is present when `minContains` is zero.
  A bounds contradiction must rule out **every permitted type**: contradictory
  string bounds still allow `null` under `type: ["string", "null"]` or `nullable: true`,
  and an empty integer window does not rule out an allowed string alternative.
  Type-specific bounds without an explicit `type` likewise do not prove the entire
  schema impossible. An enum whose every member is rejected remains contradictory.
- **400 boundary violations**, for ALL body properties — required *and*
  optional — in fixed per-field order: too short (`minLength`), too long
  (`maxLength`; skipped above 4096 to keep checked-in files reviewable),
- `allOf` is merged as an **intersection**: `properties` and `required` are unioned across the branches, and where two bounds disagree the stricter one governs (`minLength: 3` beside a branch's `minLength: 40` means 40, since a 3-character value satisfies neither both). This reaches the shape where a node carries the `type` and leaves refinements to its branches.
- The `enum` member picked satisfies the schema's own declared `type` — real specs write `{type: "string", enum: [true, false]}` — and `required`/`properties` are read **through `allOf`**, so an object composed from branches gets every field the composition demands rather than an empty body.
- An object whose properties live in a **union branch** is built from that branch. A node declaring `type: "object"` alongside a `oneOf`/`anyOf` used to produce `{}`: the explicit type sent it straight to the object case, which composes through `allOf` only. The same node WITHOUT a type worked, which is what kept it hidden. The first branch is taken, since a union offers alternatives rather than an intersection.
- **The mirror shape too**: the node declares the `properties` once and each branch says only *which of them* this form needs — urlbox.io's `RenderRequest` is `{oneOf: [{required: ["url"]}, {required: ["html"]}], properties: {url, html, format, …}}`, which is how a two-form POST gets written. A branch was read only when the node owned nothing at all, so this one composed to `{}`: the base body satisfied no branch, crust's own validator answered `anyOf`, and every negative case of the operation went behind `crust's own value for the body (anyOf) does not satisfy the schema` — urlbox generated **no cases from its whole spec**. Now a branch is read when the composed view **cannot satisfy one**: a branch requiring nothing is satisfied by anything, and a branch the node's own `required` already satisfies is *not* read, because on a `oneOf` adding the other alternative makes the body match two branches and breaks the very thing being composed for. 93 operations across 23 of the corpus's specs write this shape: the mentions blaming crust's body went **23 → 0**, the operations reporting *no negative cases at all* went **21 → 0**, cases rose **5,888 → 5,996** and **no spec lost one**. The control is the 31 union-body specs that do not write it — 29 byte-identical in both cases and notices (whatsapp's `audio`/`image` body composes exactly as before), the other two gained cases and lost a notice, their union being this shape one level deeper than the scan reaches.
- `exclusiveMinimum`/`exclusiveMaximum` are honoured in **both spellings** — 3.0's boolean modifier on `minimum`/`maximum`, and 3.1's number — so a `{maximum: 1, exclusiveMaximum: true}` field is never answered with `1`, the one value it excludes. Numeric exclusive bounds intersect with inclusive bounds rather than replacing them: `{minimum: 10, exclusiveMinimum: 0}` still requires at least 10. Open integer endpoints are rounded inward before checking whether the window admits an integer. `multipleOf` tolerates decimal division noise (`0.3 / 0.1`) with a bounded tolerance; a large fractional quotient such as `1000000000.25 / 1` is never treated as integral. Where a `format` and a `pattern` are both declared, the format constant is used only if it satisfies the pattern: `format: email` beside a pattern whose TLD is 2-5 letters rejects `gen@crust.fixture`, which has seven. And the field-name heuristics yield to an explicit `format` as well as to a `pattern` and a length bound — a field called `first_email_date` declaring `format: date-time` was getting the email constant.
- Formats the generator has no constant of its own for — `uri`/`url` above all — fall through to the same defaults the mock uses. Its four fixed constants (email, uuid, date, date-time) keep their values so existing matrices do not churn. And the field-name heuristics yield to anything the schema actually states — an explicit `pattern`, and equally a length bound: `client_id: {type: "string", maxLength: 20}` never mentions uuid, and the 36-character one does not fit. An explicit `format` is different: there the schema asked for the value itself, and a `maxLength` too small for it is the spec contradicting itself, which crust leaves visible. An explicit `pattern` also **outranks the field-name heuristics**: a field called `job_id` carrying `^job-[0-9]{3}$` gets a value matching the pattern, not the stable uuid, because a guess from a name must not beat what the schema says.
- The **valid base body honours the schema's own bounds** — `maxLength`, `minLength`, `minItems`/`maxItems`, `minimum`/`maximum`. Every 400-case perturbs that body, so where it was already invalid the expected 400 could arrive for the wrong reason: a false pass, which is the one thing crust must never produce. The fixed format values (`gen@crust.fixture`, the stable uuid) are deliberately unchanged, since checked-in matrices are CI-diffed against a regeneration.
- A **wrong-type case is only generated when the value is actually rejected**. A field whose schema constrains nothing — `{properties: {…}}` with no `type`, a description-only node — has no wrong value, and such a case would assert `-> 400` for a request a correct API answers 200: a test that fails against a correct implementation. 6,101 were derivable from the APIs-guru corpus. crust owns the validator, so it asks it rather than guessing.
- A missing `type` is **inferred from the keywords present**, shared with the mock — so `{minLength: 3}` with no type now yields the boundary case it silently skipped before.
- A **body crust cannot fill carries no cases it cannot attribute**. The pattern sampler returns its placeholder for a pattern it cannot read, which is *knowingly* wrong for the mock and was quietly wrong here: the placeholder landed in the base body, so a case about `name` shipped a body invalid in `subnetId`. The 400 then names `subnetId`, and the case fails a correct implementation or passes for a reason unrelated to its own name. 1,799 of the 164,473 request-body fields in the APIs-guru corpus were in that state, and the bulk of them were readable all along — crust was refusing groups (see the mock's `string` rule below). Reading groups took the 39 specs that were still losing cases from 186 declined fields down to 11, with nothing that used to build falling back; what remains is a lookahead, `\A`/`\Z` anchors, and a JavaScript regex literal written into `pattern`. So the base body is checked with crust's own validator and every case whose 400 could name a field other than the one it asserts is dropped — keeping the cases about the invalid field itself, and the 401/403/404 cases, whose gate answers before the body is read. The drop is printed (`gen-fixtures: 2 case(s) skipped for POST /things — crust's own value for 'subnetId' (pattern) does not satisfy the schema, so a 400 from that body would name the wrong field`): a smaller suite is a fact to report, not a silence to ship.
- **A drop notice says whose fault it is.** Some specs allow no value at all: `VMDiskType: {type: integer, format: int32, enum: ["0 (StandardHDD)", "1 (StandardSSD)", "2 (PremiumSSD)"]}` (visualstudio.com/v1 — the enum members are YAML strings beside an int32), or `{type: string, enum: [true, false]}` (apptigent). No generator fills those fields, so blaming crust's value for one sends the reader to the wrong repo. The notice asks the validator the only question that settles it — does *any* member of that enum satisfy the node holding it — and when none does it names the contradiction and where it sits. The same reading (new in 0.4.2) covers the non-enum spellings of "no value fits": an empty numeric window (`{integer, minimum: 1.5, maximum: 1.9}` admits no integer), `minLength` above `maxLength`, `minItems` above `maxItems`, and `uniqueItems` demanding more distinct members than `items` can supply (`minItems: 2` over `items: {enum: ["only"]}` asks for two distinct values from a one-value set). Each is named as the spec's contradiction rather than crust's, and the distinct-value count is an **upper bound** — a member the proof layer cannot judge stays counted — so an unsatisfiable verdict is never a guess. A case that *removes* the unsatisfiable field survives: with the field absent the contradiction is absent, so its only defect is the missing requirement it asserts. `gen-fixtures: 3 case(s) skipped for PATCH /api/v1/tenant/{tenantId}/Pool/{poolName} — the SPEC contradicts itself: 'vmSpecs' — /diskType: enum ["0 (StandardHDD)", "1 (StandardSSD)", "2 (PremiumSSD)"] fails type, so a 400 from that body would name the wrong field` (that one is real, from visualstudio.com/v1; dracoon.team puts an `enum` of strings on a `type: array` node, and apptigent writes `{type: string, enum: [true, false]}`). Fields where crust's own value is what breaks keep the old wording, since that is the half you can file against crust, and a body with both says both. Only keywords that MUST hold are followed, so a contradiction in an optional field is not reported (the base body omits optional fields) and a union is the spec's only when *every* branch is unsatisfiable. Across the 39 APIs-guru specs that emit these notices the mentions naming crust's value went 68, then 24 once a body declared across `allOf` branches was read as one body (above), then 7. What those 7 name: a lookahead, `\A`/`\Z` anchors, an enum, and two `pattern`s written as JavaScript regex literals (`/^[a-z0-9._]+$/`), which cannot match as written — the leading `/` is a literal, so the `^` behind it asserts a start the string has already left. The summary ends with `note: N operation(s) left with no negative cases` (32 of them across those specs) — "40 cases dropped" and "this operation is uncovered" are different facts, and per-operation notices are the first thing a harness greps away.
- Every `$ref` is inlined once and **shared**, and inlining stops after 200,000 nodes. azure's `network-applicationGateway` is a DAG of a few schemas referenced from many places: copying at each occurrence turned a few-MB spec into a 2.03 GB structure — 17s where it survived and OUT OF MEMORY on five of nine versions, so `gen-fixtures` there did not run slowly, it did not run. Past the budget a `$ref` inlines as `{}`, exactly as a cyclic one does, and gen-fixtures says so on stderr: fewer generated cases, none of them wrong.
- A keyword written **beside a `$ref`** is read by the rule the mock reads it with, not by "everything wins". Narrowing ones apply — `enum`, `const`, `format`, `pattern`, the bounds, `example`, `examples`, `default`: that is how a spec restricts one use of a shared type (ideal-postcodes narrows a referenced string with a `pattern`). Structural ones do not — `type`, `properties`, `items`, `required`, `additionalProperties`, `allOf`/`oneOf`/`anyOf`, `nullable`, `discriminator` — for the same reason the mock ignores them (see its `oneOf`/`$ref` rule: sibling keywords were illegal beside `$ref` before 3.1, so Swagger-2 conversions are full of leftovers), and because a generated case asserts against **crust's own validator**, which resolves a `$ref` and validates the resolved node alone. Both directions follow from that. britbox writes `{$ref: ItvDeleteAccountRequest, type: string}` in an openapi 3.0.0 document, and that used to inline as a string carrying the target's `required` and `properties` — a node no value satisfies — so crust's own base body failed crust's own validator and **all four of that spec's JSON-body operations were dropped** behind `crust's own value for the body (type)`; they now generate 16 cases, `missing required 'profileToken'` among them. digitalocean writes `{$ref: …, required: [droplet_ids]}`, and crust no longer fills that field in a body — because the validator would not 400 without it either, so a case built from the sibling would assert a 400 that crust's mock answers 200. Measured across 4,138 specs: 2,274 put a keyword beside a `$ref`, 180 of them a structural one (2,003 sites — azure 104 specs, twilio 32; `type` 157, `nullable` 43), of which 118 are Swagger 2.0, 56 openapi 3.0.x and only 6 are 3.1. Dialect is deliberately not part of the rule: 3.1 legalises siblings without making a conflicting `type` any less ambiguous, and honouring them there would put the two halves of crust back in disagreement over exactly those 6 specs. Annotations (`description`, `title`) go the same way as the structural siblings, so a generated `output.schema` can carry one less description than it used to; nothing ever validated on it.
- A **Swagger 2.0 `in: body` parameter is the operation's request body.** 2.0 has no `requestBody` — the body is a parameter — and the conversion dropped it, so a Swagger 2.0 spec could get no 400 matrix at all, however carefully it documented its 400s: `aiception.com` emitted 5 cases and `adafruit.com` 68, none of them about a body. Measured over the corpus with references resolved, **1,528 specs and 10,870 operations** declare their bodies this way — 10,083 on the operation, 775 through `$ref: #/parameters/…`, 12 on the path item. (My first two scans said 1,443 and 10,083: they matched `in == "body"` and so never saw a body arriving by `$ref`. The control caught it — a "body-less" control spec whose output tree changed.) The conversion now moves the parameter where both halves read it, so cases went **1,818 → 3,711** across that population, qualifying collections went **0 → 68** (a 2.0 spec could never produce a CRUD flow before), 38 specs moved off absolute zero, and **no spec lost a case**. The control is 120 Swagger-2 specs with no body parameter: **0 of 120** differ in their generated tree, hashed rather than counted. `consumes` picks the media type, operation-level first, JSON preferred, and a non-JSON one is carried as declared — crust does not validate form bodies, so a case built from one would assert a 400 its own mock never returns. One consequence to expect: the 401/403/404 cases of a 2.0 operation now send the body the spec declares instead of nothing, since a route may validate the body before it checks who is calling — on a method that can carry one, `GET` and `HEAD` excepted (see the rule below).
  below minimum / above maximum (`maximum: Number.MAX_SAFE_INTEGER` is
  treated as an "unbounded" sentinel and skipped), and pattern violation
  (separate from wrong type, even for required fields). Pattern-constrained
  strings and date/date-time strings use an object as the wrong-type value,
  never a string that merely violates the pattern or format. A permissive
  pattern drops only its still-valid pattern mutation. Nullable zod-style `anyOf: [X, {type: "null"}]`
  wrappers are unwrapped, and OpenAPI 3.1's `type: ["string","null"]` union
  form is read the same way, so nullable fields get their boundary cases too
  under either spelling — and the wrong-type case for such a field is a value
  of a genuinely wrong type, never `null` (which the union permits and so
  would assert nothing).
  One op-level **unexpected extra property** case is added when the body
  schema has `additionalProperties: false`; it asserts only status +
  `code === "validation"` (unknown-key naming in `fieldErrors` varies by
  server). Regenerating a spec that predates the boundary matrix yields a
  purely additive diff — existing case names, order and bodies are
  untouched.
- **A body on `GET` or `HEAD` generates no request that carries one.** No client can send that
  request: `fetch` refuses to build it (`fetch() request with GET/HEAD/OPTIONS method cannot have
  body.`), so the generated case did not *fail*, it ERRORED — running a pre-fix generated suite
  through `test-fixture` reads `error: fetch() request with GET/HEAD/OPTIONS method cannot have
  body.` And Bun discards a `GET` body even when a raw client sends one (see the mock's
  `--validate` rule), so there is no request crust could emit that the API would ever see. The
  body is therefore read only for a method that can carry one: the operation's 401/403/404 cases
  survive, minus the body they used to carry, and the 400 matrix is not derived at all. Across
  the 29 corpus specs that declare a body on `GET` (270 operations; openapi 3.x — the 9 Swagger
  2.0 ones never get a body in the first place, see above) GET cases carrying a body went
  **15 → 0**, 408 of the 414 GET cases remain, and the 6 that went were the 400-matrix cases that
  could never run — what crust *can* send on a `GET` it still sends. The loss is disclosed, not
  shipped as silence: `gen-fixtures: 1 operation(s) document a request body on GET or HEAD —
  crust sends no body with those methods (fetch refuses the request), so their 400 matrix is not
  generated; 1 of them now have no negative cases at all`, and those operations count toward the
  `note: N operation(s) left with no negative cases` aggregate (261 of the 270 across that
  population). Control: 120 corpus specs with a body on POST/PUT/PATCH and none on GET/HEAD —
  **0 of 120** generated trees differ, hashed rather than counted.

#### Generated CRUD flows

Unless `--no-flows`, qualifying collection paths also get a **CRUD flow
suite**: `--out/flows/flows.gen.pipes` plus a sibling `flows.gen.setup.ts`
that [test-pipes](#test-pipes) auto-detects — zero extra flags to run. A
collection path `P` qualifies when it has a POST with an `application/json`
request schema and a documented 2xx, an item path `P/{param}` with at least
one of GET/PUT/PATCH/DELETE exists, `P` carries no path params beyond the
scope param (nested collections are skipped with a stdout notice), and the
created id's location is derivable from the POST's 2xx response (the media
`example`, else `schema.properties`: top-level `id`, else the first
object-valued property containing an `id`; not derivable → skipped with a
notice). A flow whose derived create body crust cannot fill — a required field
whose pattern it cannot build — is also skipped with a notice instead of
shipped: its very first step would 400 against a correct implementation, so
the flow would fail for a reason nobody wrote.

Each flow chains create → read → update → delete → read-after-delete using
the [capture](#shorthand-fixture-grammar) stage — the POST captures the new
id into `$GEN_ID_<T>`, later lines interpolate it into the item URL. Update
(prefers PATCH) / delete / tombstone-404 lines are emitted only when the
spec documents those ops (the 404 read needs both a DELETE and a documented
404 on the GET). Statuses come from each op's lowest documented 2xx. The
generated setup module adapts the standard setup contract: it calls
`shared()` + `headersFor(ctx, "member")` to seed `$GEN_AUTH_HEADER` and
`resolvePath` per flow to seed `$GEN_URL_<T>`. SQL assertions are not
derivable from a spec, so none are emitted — add DB-level checks in a
hand-written `.pipes` file.

Read assertions use the **GET operation's own response shape**, independently
of the POST's capture path. A bare create response and a wrapped read response
(or the reverse) can therefore participate in the same flow. When GET documents
no id path or no path for the changed field, that read is explicitly labeled
`status-only`, with a comment stating that identity or persistence is not
asserted; a POST response path is never borrowed as evidence about GET.
After an update changes a field, a documented read-back path is compared using
**structural JSON equality**: scalar types and array order matter, nested
objects and nulls are preserved, and object key order does not matter.
String coercion cannot turn a wrong object, array, or scalar type into a pass.

Some creates need values a spec can't express — business date rules,
foreign keys to live rows. The setup module may export
`flowOverrides: Record<template, { body?: object; skip?: boolean }>`:
`body` merges over the derived schema-valid create body, `skip` drops the
flow entirely (a required FK no static value can satisfy). Skips are
reported at generation time.

#### The setup-module contract

##### Security and required-query baselines

Fixture generation resolves operation `security` over root security. An explicit
`security: []` or an anonymous `{}` alternative permits anonymous access. Otherwise,
validation and unknown-resource cases use `headersFor(ctx, "member")`, and generated
fixtures check that its headers satisfy a supported security alternative. Alternatives
are OR; schemes within one alternative are AND. Bearer, Basic, and header API keys
with empty scope lists are supported. Cookie/query authentication, scoped OAuth,
unresolved schemes, and incompatible same-header combinations are not silently
treated as public: an operation with no supported alternative is disclosed in
`gen-manifest.json` and omitted. When security is absent, the legacy middleware-401
description heuristic remains the fallback. Security selects credentials; it does
not invent undocumented 401 or 403 expectations.

Path-item and operation parameters are merged by `(name, in)`, with the operation
overriding the path item. Every fixture family carries required query parameters.
The setup module may additionally export:

- `parameterValues: Record<"METHOD /path", Record<string, unknown>>` — reviewed,
  non-secret query baselines. Unknown operations or query names are errors. Values
  are validated against the supported parameter-schema fragment, including local
  referenced constraints, and embedded in generated fixtures;
  **never put credentials or private resource data here**.
- `resolveParameter(ctx, operation, name)` — an optional lazy, sync or async resolver
  for required query values not available statically. It is called only when a
  fixture executes, never during generation. Return a scalar or a nonempty array
  of scalars as declared by the parameter. The resolver owns full schema and
  application validity; runtime guards reject missing, non-finite, or structurally
  unsupported results, and the wire-format limitations below, before a request
  is sent.

Without an override, a schema default, parameter/schema example, or first enum
member supplies the baseline. Otherwise a required parameter needs the lazy
resolver; the generator does not guess business strings such as `node_type`.
Documented values can still be stale or insufficient for application rules:
review them before execution. An operation without a usable baseline is reported
as unsupported instead of receiving misleading negative tests.

Static baselines fail closed when the generator cannot judge a constraint:
`multipleOf`, `oneOf` (exactly-one semantics), `not`, `const`, `uniqueItems`, and
other unsupported assertions are disclosed and the operation is omitted. The check
also covers array items and every `allOf`/`anyOf` branch, including local references.
Original query schemas are checked before accepting the dereferenced result;
assertion siblings of `$ref` are unsupported rather than silently discarded.
Unknown formats, invalid patterns, malformed constraints, unresolved/cyclic references,
and empty or annotation-only branches are not proof of a valid static prerequisite.
Supported types, enums, bounds, patterns, array limits, and fully covered
`allOf`/`anyOf` compositions still use schema validation. Generator-local string
length checks count Unicode code points, not UTF-16 units or grapheme clusters:
an emoji counts as one, while `e` followed by a combining accent counts as two.
These checks apply through references, compositions, and array items; each
`anyOf` alternative must pass its own complete set of constraints. The shared
mock validator is unchanged. An unsupported static baseline is not silently
replaced by a lazy resolver.

Static string formats use conservative, generator-local proofs rather than
regex shape alone. All of these subsets reject controls, spaces, and non-ASCII
text (URI percent-encoding is allowed):

- `date`: a real Gregorian calendar date in years `0001`–`9999`, with month/day
  ranges and leap years checked.
- `date-time`: the same calendar check plus RFC 3339 `T`/`t`, hours `00`–`23`,
  minutes/seconds `00`–`59`, optional fractional seconds, and a required `Z`/`z`
  or `±HH:MM` offset (hours `00`–`23`, minutes `00`–`59`). No timezone-less
  timestamps, space separator, compact offsets, year zero, or leap seconds.
- `uuid`: canonical hyphenated RFC 4122 versions 1–5 with the RFC variant bits,
  or the nil UUID; hexadecimal case is ignored. Other UUID versions and
  representations are outside this static subset.
- `email`: an unquoted ASCII dot-atom local part (at most 64 characters), DNS
  labels (at most 63 characters each), an alphabetic final label of 2–63
  characters, and at most 254 characters overall. Quoted local parts, address
  literals, internationalized addresses, and single-label domains are excluded.
- `uri`: absolute HTTP(S) URIs with ASCII DNS-label hosts or canonical dotted
  IPv4, optional ports `0`–`65535`, RFC 3986 component characters, and well-formed
  percent escapes. No userinfo, IPv6 literals, non-HTTP schemes, raw Unicode,
  trailing-dot hosts, or WHATWG-only repairs such as backslashes or shortened IPv4.

A value outside these subsets is omitted and disclosed as an unproven static
baseline, not declared invalid under every possible interpretation of its format.
No DNS, mailbox, or resource-existence checks are performed. For intentionally
broader contracts, a lazy resolver with no static baseline retains responsibility
for full schema and application validity; it does not gain runtime format or
length validation from these generation-time checks.

This increment supports query `form` scalars and scalar arrays (`explode` true
or false), encoding reserved characters and preserving unrelated existing query
parameters. Parameter values replace existing values of the same name. Required
header/cookie parameters, query objects, content-based parameters, other styles,
and `allowReserved: true` are disclosed as unsupported. Optional query parameters
are omitted unless explicitly configured. Query-negative matrices are not generated.
Non-exploded arrays cannot contain comma-bearing string elements: encoding a comma
does not distinguish element data from the delimiter after query decoding. Use
exploded arrays only when the contract permits them. Numeric integral values with
absolute magnitude at least `1e21` are unsupported because JavaScript emits them
in exponent form rather than the integer wire syntax; smaller decimal-form integers
and finite fractional numbers remain supported. Both restrictions apply to static
baselines and lazy resolver results, including numeric array elements.
Malformed Unicode (unpaired UTF-16 surrogates) in scalar values, string array
elements, or required/configured query names is also rejected before URL encoding
can silently replace it. Valid surrogate pairs and BMP text round-trip unchanged.
The emitted URL helper also guards parameter names before calling a lazy resolver.
Runtime parameter values and credentials are never recorded in the manifest;
query prerequisites are names only. CRUD pipes flows requiring these query/security
plans are omitted and disclosed until their emitter supports the same guarantees.
Eligibility is checked against the original operation graph: if the create, read,
selected update (PATCH before PUT), or DELETE step is unsupported, the entire
candidate flow is omitted with the blocked operation named. A blocked cleanup
step is never silently dropped to emit a partial flow.

Generated files are app-agnostic: they import ONLY from the `--setup` module
(the import specifier is rewritten relative to `--out`). That module carries
every app-specific detail and must export:

- `shared(): Promise<Ctx>` — promise-cached scenario factory (roles, ids).
  Wired as every fixture's `setup`, so it MUST cache: build the scenario once
  on first call and return the same promise afterwards (safe under
  `--threads`). It must also be **lazy** — no side effects at module import
  time, because the generator imports the module at generation time just to
  read the scope config.
- `headersFor(ctx, role: "none" | "member" | "outsider"): Record<string,
  string>` — request headers for a caller in that role. `"member"` must
  clear both the auth and scope gates; `"outsider"` is authenticated but has
  no membership in the shared scope. Generated code only calls it with
  `"member"`/`"outsider"` — unauthenticated cases use `JSON_HEADERS`
  directly.
- `resolvePath(ctx, template: string): string` — takes the raw path template
  with `{param}` placeholders, substitutes scope params from ctx,
  substitutes any other `{param}` with a random uuid, and prefixes the API
  base URL; returns the absolute request URL.
- `resolveKnownPath?(ctx, template: string): string` — new in 0.4.2, optional, and the only
  way to get a validation matrix on an **item path** (`PUT /items/{id}`). A
  random uuid names no resource, and a server that resolves the resource
  before reading the body answers `404` — so a case that sends an invalid body
  to `{itemId}` would fail against a correct implementation, for a reason no
  spec states. crust cannot know which order a server uses, and it emits the
  `-> 404` case for that same random id, so it will not also assert `400`
  there: those cases are skipped with a notice naming them, and the manifest
  records each under `unsupported`. Export `resolveKnownPath` to get them
  back — same job as `resolvePath`, but every non-scope `{param}` is filled
  with the id of a resource that **exists**, one `shared()` created. Cases that
  need it are emitted through this function and the manifest names the
  requirement as `known-resource:<param>` instead of `resource:<param>`.
- `scopeParam: string | null` — the template param name that marks a path as
  scope-gated (e.g. `"buildingId"`). An op is scope-gated when its path's
  FIRST template param has this name. `null` disables 403 derivation
  entirely.
- `scopeRoots?: string[]` — optional path prefixes (e.g. `"/api/buildings"`)
  whose immediately following first template param is the scope id even when
  it has a different name (`/api/buildings/{id}`).
- `JSON_HEADERS: Record<string, string>` — plain unauthenticated JSON
  headers, used for role `"none"`.
- `expectations?: { validationStatus?: number; validationEnvelope?:
  "crust" | "fastapi"; concealment?: "404" | "403"; serverErrorStatus?:
  boolean; validationErrorTypes?: Record<string, string>; operations?:
  Record<string, { validationStatus?: number; validationEnvelope?: "crust" |
  "fastapi"; errorStatus?: number }> }` — new in 0.3.6: reviewed expectation
  overrides for backends whose contract disagrees with the 400 convention, so
  their matrices are correct **without hand-editing generated files**.
  `validationStatus` sets the validation-matrix status (e.g. `422`);
  `concealment` sets the status of the unknown-id / outsider case family when
  the spec documents neither (an API that answers `404` to outsiders to hide
  existence, or `403` to hide non-existence); `operations` overrides any of
  the three per operation, keyed exactly `"METHOD /path"` as the spec writes
  it, method uppercase — per-operation beats global. **A documented status
  always wins**: configuration fills gaps in the contract, it never
  contradicts it — a documented `400` beats a configured `422` even with an
  envelope set — and configured cases carry `configured:<setup-module>`
  provenance in the manifest. Validated hard at generation time — unknown
  keys, non-integer or out-of-range statuses, an envelope
  value that is neither `crust` nor `fastapi`, or operation keys the spec
  does not have refuse the generation with exit 2 and write nothing (a
  typo'd key would silently configure nothing, so it is an error, not a
  warning).

  Configured statuses are **4xx** (`400–499`, new in 0.4.2). A fixture cannot hold a server
  to "this request makes it fail": a `500` expectation plus an error-shaped
  body turns a crash into a passing negative test. `serverErrorStatus: true`
  is the explicit opt-in for a gateway that genuinely surfaces validation as a
  `5xx`; it widens the bound to `400–599` for the global and per-operation
  statuses and prints a notice on every generation that uses it, because a
  case that passes on a crash must never be quiet about it.

  `validationErrorTypes` (new in 0.4.2) upgrades a `fastapi` matcher from "an error named this
  field" to "**this rule** failed". It maps a crust constraint name — `required`,
  `type`, `enum`, `pattern`, `minLength`, `maxLength`, `minimum`, `maximum`,
  `additionalProperties` — to the error code this API puts in the entry's `type`
  for it; pydantic v2 answers `minLength` with `string_too_short`, `required`
  with `missing`. A mapped code is asserted only when the effective envelope is
  `fastapi` and the full mutated body's proof reports that exact rule at that
  exact field path. A violation of another rule or a nested child does not earn
  the mapped code; the case stays field-attributed instead.
  Where the constraint is proven and mapped the matcher asserts that code, so
  an unrelated error at the right location (`type: "unrelated_failure"`) fails
  the case instead of satisfying it. An unmapped constraint stays
  field-attributed: crust will not guess a server's error vocabulary and call
  the guess a proof. The crust envelope carries no machine-readable rule code at
  all, so it stays field-attributed by construction.

  Every validation case records how strong its matcher actually is as
  `validationOracle.attribution`: `"status"` (rejected, location not claimed),
  `"field"` (an error named this field) or `"constraint"` (the named rule
  failed, per a configured code). `validationOracle.constraint` names the
  specific keyword — finer than the mutation `kind`, which collapses
  `minLength`/`maxLength`/`minimum`/`maximum` into `bound`.

  `validationEnvelope` (new in 0.3.8) sets the **shape** of the expected
  validation response — never its status, and never inferred from one.
  Omitted, the matrix keeps the existing Crust form (`{ error, code:
  "validation", fieldErrors }`) byte for byte. Set to `"fastapi"`, each
  validation case additionally expects a FastAPI-shaped body: a `detail`
  array containing an error whose `loc` equals the case's own body location
  (`["body", "<field>"]`, derived from the mutated schema field, never
  parsed from a case name; an unexpected-property case targets the synthetic
  field `crustUnexpectedProp`) with nonempty string `msg` and `type`. No
  message text is ever matched — the location is the contract, and the rule
  behind it only becomes part of that contract when `validationErrorTypes`
  names the code this API emits for it. A wrong-field
  error, a query/path location, a malformed entry or a generic body fails
  under **either** envelope, and a case whose mutation cannot be attributed
  to a body location is dropped and disclosed in the manifest's `unsupported`
  list rather than weakened. The documented response schema stays attached —
  the predicate and the schema are cumulative, and neither is permissive.
  Envelope selection does not resolve auth or resource-validity attribution,
  dual-status attribution, mutation safety or approvals: the manifest still
  records generation only. The manifest records the choice as
  `validationOracle: { envelope, source, target, constraint, attribution }` on
  the entries it applies
  to — `source` is `"default"` for the omitted convention and
  `configured:<setup-module>` for an explicit choice, `target` the body
  location with its mutation kind, `attribution` how strong the emitted
  matcher is — while `expectationSource` keeps its
  status-provenance semantics.

  ```ts
  export const expectations = {
    validationStatus: 422, // this backend answers 422, never 400
    validationEnvelope: "fastapi", // …and 422 bodies are FastAPI-shaped
    concealment: "404", // unknown ids and outsiders both get 404
    // pydantic names the rule, so the case can assert the rule, not just the field
    validationErrorTypes: { minLength: "string_too_short", required: "missing" },
    operations: {
      // this one really does 400, Crust-shaped — per-operation beats global
      "POST /api/reports": { validationStatus: 400, validationEnvelope: "crust" },
    },
  };
  ```

A complete runnable module to copy lives at
[`examples/gen-setup.ts`](../examples/gen-setup.ts). **crust does not ship
`./tests/gen-setup.ts` — that path is the default by convention in your own
repo.** Run `gen-fixtures` without one and it says so, naming the path it
looked at, the template to copy and the `--setup` flag.

**If you get `generated 0 cases`:** inspect stdout and `gen-manifest.json`
for unsupported security/query prerequisites as well as missing expectations.
Security never invents response statuses. A 401 case needs a documented 401
and effective authenticated security (or the middleware-description fallback
only when security is absent). A 403 needs `scopeParam` plus a documented 403;
unknown-id cases need non-scope path params and a documented 404. Reviewed
`expectations` can fill supported validation/concealment gaps. The body
validation matrix needs a JSON request schema and a documented validation
status or reviewed `validationStatus`. Zero generated cases is not proof
that the API has no negative cases to test.

Exit codes: `0` generated, `1` generation error (including a setup module
missing `scopeParam`), `2` bad args or a refused setup-module `expectations`
config.

### mock-server

Boots a `Bun.serve` instance that mocks every operation in an OpenAPI 3.x spec — useful for frontend dev before the backend exists, demoing a pipeline, or seeding fixture tests against an upstream you don't want to spin up.

The boot line also names **patterns written as JavaScript regex literals** — `/^[0-9]{5}$/i`, delimiters and flags included, where JSON Schema expects a bare regex. The leading slash is then matched literally, so NO value can satisfy the pattern and every response carrying one is unsatisfiable — silently, because the failures look like ordinary validation noise. crust does not rewrite them: guessing at what a spec meant is how a mock starts lying. It names them, as it does Express-style `:param` paths.

OpenAPI 3.1 made `paths` optional, so a document describing only `webhooks` (or only reusable `components`) loads and mocks **0 routes** — the boot line names the webhook count, because webhooks are callbacks the API *sends* you, not endpoints to serve. A document with no `paths`, no `webhooks` and no `components` is still a load error.

```bash
mock-server --swagger ./openapi.yaml --port 4000
mock-server --swagger https://petstore3.swagger.io/api/v3/openapi.json --port 4747
mock-server --swagger ./spec.json --port 0 --host 127.0.0.1   # OS-assigned port
mock-server --swagger ./openapi.yaml --port 4000 --stateful   # in-memory CRUD
```

Flags: `--swagger <url-or-path>` (required; URL or local `.json`/`.yaml`/`.yml`; Swagger 2.0 specs are auto-converted to OpenAPI 3.x), `--port N` (default `3000`, `0` = ephemeral), `--host addr` (default `0.0.0.0`), `--stateful` (CRUD layer — see below), `--state <path|url>` (persist the CRUD state in sqlite/postgres — see below; implies `--stateful`, excludes `--proxy`), `--seed <file.json>` (insert boot data into empty collections — see below; implies `--stateful`, excludes `--proxy`), `--validate` (reject spec-violating requests with `422` — see below), `--strict` (also enforce literal `additionalProperties: false` — see below; implies `--validate`), `--proxy <upstream>` (validation-proxy mode — see below; mutually exclusive with `--stateful`), `--proxy-timeout N` (upstream timeout in ms, default `30000`), `--report <path>` (append violations as NDJSON; requires `--proxy`).

Response bodies are picked example-first, schema-fallback:

1. `content.<media>.example` wins outright. A response written as `{ $ref: "#/components/responses/Foo" }` is resolved first — before this, such an operation mocked a `null` body.
2. Otherwise the first entry in `content.<media>.examples`.
3. Otherwise the schema is walked.

   **Type.** Where a node omits `type` it is inferred from the keywords present: `format`, `pattern` and the length bounds are string-only; the numeric bounds are number-only; `properties`/`items` say object and array; an `enum` says the type of the member picked. `type` is optional in JSON Schema and the other keywords are not decoration — sinao writes `items: {format: "string"}`, and crust used to emit `[null]` for it. A node stating none of them still has no type. The 3.1 union form `type: ["string","null"]` synthesises the first **non-`null`** member, so a nullable field still gets representative data.

   **`string`** → a value satisfying the schema's own constraints. A format-aware default for `email`, `date-time`, `uuid`, `uri`; otherwise a value constructed from `pattern` — character classes, `\d \w \s .`, the quantifiers `{n} {n,m} + * ?`, `\uXXXX` escapes inside a class (`[\u0031-\u0039]` **is** `[1-9]`, and AWS writes it that way), literals, and **groups** — `(?:…)` is read as the ordinary group it is, an alternation inside a group takes its first buildable branch, and a group counts as one atom so `(…){n}`, `(…)*`, `(…)+` and `(…)?` repeat what the group matched. That is the difference between a placeholder and a value for the shapes specs actually write: `^(subnet-[0-9a-f]{8}|subnet-[0-9a-f]{17})$` now yields `subnet-00000000`, `^([0-9]{1,3}\.){3}[0-9]{1,3}$` yields `0.0.0.0`, `^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{4})$` yields `AA==`. All of it **verified against the real regex before it is used**, so a construction crust cannot manage degrades to a neutral value rather than a confidently wrong one — reading more can cost a build that should have worked, never a value that is wrong. What crust still declines: a lookahead or lookbehind, a named or atomic group, a back-reference, nesting past eight levels, `\A`/`\Z` (Python anchors, which ECMA-262 reads as the letter `A`), and a pattern written as a JavaScript regex literal — see the boot line above. Alternation is never **joined**: `(a|b)` builds one branch, never `a|b`, because `matchesPattern` is an unanchored test — a joined value passes it and breaks the `maxLength` beside it. Inside a character class the pipe is simply one of its members — `[\w|-]` includes it — and is built normally. Where both a `format` and a `pattern` are declared, the pattern wins if the format default cannot satisfy it: a format names a family of values, a pattern names which of them.

   Lengths are then clamped to `minLength`/`maxLength` — but **never in a way that unmakes the match just verified**. Length is bought by widening an open-ended quantifier (`+`, `*`, `{n,}`); where a fixed-width pattern and the bound cannot both hold, the pattern wins as the narrower statement. A format-derived value is likewise never truncated, so `{format: uuid, maxLength: 8}` keeps the valid uuid instead of emitting `"00000000"`. Plain `"string"` appears only when nothing constrains the field.

   **`integer`/`number`** → `0`, or the nearest value the schema's own `minimum`/`maximum` allows (both `exclusiveMinimum`/`exclusiveMaximum` spellings honoured), so a `{"minimum": 1}` field is never mocked as `0`. **`boolean`** → `false`.

   **`array`** → `[item]`, repeated or emptied to satisfy `minItems`/`maxItems`, capped at 100 since a mock body nobody can read helps nobody.

   **`object`** → every property generated, with three refinements. An **optional** property crust cannot represent — one re-entering a cycle already expanded as far as it goes — is *omitted* rather than emitted as an empty object missing its own required fields, because absent always validates and present-and-invalid does not; a *required* property in that position still appears, presence being forced. Any name in `required` that `properties` never describes is emitted as `null`, including where a schema has `required` and no `properties` at all and where the `required` list sits on an `allOf` node while the properties live in its branches — nothing constrains such a name, and omitting it produced a body crust's own validator rejects. That placeholder never outranks a branch that *does* describe the property: turbinelabs declares `zone_key: {type: string}` in one `allOf` branch and merely requires it in another. Under `additionalProperties: false` the schema forbids the key it demands, which is unsatisfiable, so crust leaves the contradiction visible.

   **`enum`** → the first value satisfying the schema's own declared `type`. probely writes `{type: "string", enum: [null, "trial", …]}` where the null is documented prose, and taking it emits a value crust's own validator rejects; where no member fits, the first stands and the contradiction stays visible. **`const`** → that value. Schema-level **`examples`** → first entry.

   **`allOf`** is an intersection, not a replacement: branches are merged **together with the node's own `properties`**, and a schema carrying both must satisfy both. Where a property is declared in more than one place its *keywords* are merged rather than one side winning — a base contributing `type: string` and a derived schema contributing `enum` yields a value satisfying both, since neither mentions what the other declares. When the branches are not objects, the first branch producing a value wins, because `allOf` often means "this, refined" around a scalar (`allOf: [{$ref: ".../Status"}]` around an enum is the common idiom); objects win a mixed `allOf`, but a branch producing an *empty* object contributes nothing and does not outrank a sibling with real content — AWS writes every field as `allOf: [{$ref: Real}, {description: "…"}]`, and where `Real` was a list the documentation-only `{}` used to win.

   **`oneOf`/`anyOf`** → the first branch, merged with the node's own `properties` where it has them (the branch wins a conflict, being the narrower statement about which variant this is); some specs use a union purely to say "one of these *required* sets" and declare the properties on the node, and taking the branch alone yielded `null` for the whole object. Where a `discriminator` is present the chosen branch is **named**: the property takes the mapping key that selects it, or the schema's own name when there is no mapping. Both spellings are handled — the base carrying `oneOf` plus a discriminator, and the commoner inheritance form where the derived schema carries `allOf: [{$ref: Base}]` together with the discriminator whose mapping names it. A branch that pins the property itself (`const`, a single-value `enum`) keeps its own value.

   **`$ref`** — local refs into `components.schemas.*` are resolved, and **narrowing keywords written beside a `$ref` apply**: `enum`, `const`, `format`, `pattern`, the bounds, `example`/`examples`, `default`, since 3.1 permits them and they are how a spec restricts one use of a shared type. *Structural* siblings (`type`, `properties`, `items`, `required`, `nullable`, `allOf`/`oneOf`/`anyOf`) are deliberately ignored — sibling keywords were illegal beside `$ref` before 3.1, so Swagger-2 conversions are full of leftovers the tools of that era ignored, and acting on them makes correct bodies wrong. `gen-fixtures` inlines a `$ref` by this same rule, so both halves of crust read one referring node the same way (see the gen-fixtures rule above for what that unblocked).

   A **cyclic** `$ref` terminates with the properties its schema *requires* and nothing else; optional properties are dropped, which is what makes it finite, since the property closing the loop is nearly always optional. A required property that closes the loop gets the empty shape of the type it declares. A required *array* of the type being terminated is finite either way, and which answer is right depends on the ELEMENT: where the element type requires nothing of its own, the array is filled to `minItems` with that empty shape, because it costs nothing and satisfies the bound; where the element has required properties, it stays `[]`, since one element carrying none of them is valid at the top and wrong at every level below — and `--validate` then reports the bound honestly rather than crust hiding it. connect's evaluation forms are the first case (`EvaluationFormItem` requires nothing, so a terminated section keeps its `minItems: 1`); quicksight's sheet layouts are the second (`Layout` requires `Configuration`, so `Layouts` is empty and says so). Both the required list and that type are read **through `allOf`**, because real specs compose recursive types out of branches rather than declaring them on the node; reading the node alone found nothing and terminated with `null`, putting the wrong type in a body crust's own validator then rejected.

   A body expands at most **20,000 schema nodes**. Past that, a `$ref` to anything that can expand further terminates exactly as a cycle does, and mock-server says so on stderr. **A truncated body is not guaranteed to satisfy its own schema**: termination follows the same element rule as a cycle, so where the budget runs out on a required array whose element type has requirements of its own, the value is `[]` against its own `minItems`. `--validate` reports where. The warning used to claim the opposite, which told the operator not to look for it. A `$ref` to a **scalar** is still followed, because it cannot recurse, costs one step, and is where the useful value lives. Some real graphs are *mutually* recursive — presalytics.io/ooxml has `Slide.Slides.Details` referencing `Shared.*.Details` referencing back — and with per-path cycle detection the cost of a complete body grows with the number of **paths** rather than nodes: 52 million expansions for 134 responses, 53 seconds for that one file, which from outside is a hang with no explanation.

Status code selection within a matched operation: `200` → `201` → first `2xx` → `default` → first defined. `application/json` content is preferred; otherwise the first content type — and the response is **served with that content type**, not always `application/json`. A non-JSON type (`text/html`, `application/javascript`) is written as text rather than serialised as JSON: a mock that claims `text/html` and sends a JSON document is lying twice, and `--proxy` rejects its own mock for it. Routes with literal segments take precedence over `{param}` siblings, so `GET /pets/mine` wins over `GET /pets/{id}`.

A path templated the Express way — `/things/:id` rather than OpenAPI's `/things/{id}` — is matched **literally**, because rewriting someone's spec is a worse failure than the one it fixes. mock-server names the count on stderr at boot, since the route total would otherwise look healthy while those routes are unreachable by any real client.

Unmatched paths return `404`; matched paths with the wrong method return `405`. Per request, one line goes to stderr:

```text
GET    /pets        200  3ms
POST   /pets        201  2ms
DELETE /pets/99     404  0ms
```

Ctrl-C (or `SIGTERM`) shuts the server down cleanly. Limits: remote `$ref` resolution, faker-style data, and hot-reload are not supported yet.

#### Stateful mode (`--stateful`)

By default the mock is stateless — every request replays the spec's example.
`--stateful` adds a CRUD layer on top, so what you POST is what you GET back:

- `POST /things` **creates**: the stored entity is the spec-synthesized base
  merged **under** the request body, plus an `id` (yours if the body has one,
  else a random uuid).
- `GET /things/{id}` returns the stored entity; `GET /things` returns
  everything stored, **shaped like the spec's collection envelope** (a
  documented `{ items: [...] }` wrapper is preserved; a bare array stays a
  bare array).
- `PATCH`/`PUT /things/{id}` **merge** the body over the stored entity.
- `DELETE /things/{id}` removes it and returns `204`; unknown ids `404`.

**Trailing-slash collections share state with their item route.** A documented
`/things/` collection associates with `/things/{id}` when `/things` is absent.
If both `/things` and `/things/` are documented, they remain separate and
`/things/{id}` uses `/things`. HTTP routing stays exact: this does not add
aliases or redirects. Seed files and persistent storage use the original
collection template, including its trailing slash.

**Entity envelopes are detected and honored.** If the collection POST's
201 example (or schema-synthesized body) is an object with exactly one
object-valued property and no top-level `id` — e.g.
`{"thing": {"id": "…", "name": "…"}}` — that key is treated as the entity
envelope: the store keeps the **bare** entity, POST responds
`{"thing": {…, "id": "<real id>"}}` (so a pipeline capturing `t.thing.id`
round-trips), item GET/PATCH/PUT responses re-wrap with the item GET's
envelope (falling back to the POST's), and request bodies arriving wrapped
(`{"thing": {…}}`, per the POST's request example) are unwrapped before
storing. Detection is deterministic and **flat on ambiguity** — two
object-valued props, a top-level `id`, or a non-object body all mean the
flat behavior above, unchanged.

**Untouched collections keep serving spec examples** — consumers see no
change until they write. State lives in memory by default (restart = clean
slate); add `--state` to persist it.

#### Persistent state & seeding (`--state`, `--seed`)

`--state <path|url>` (implies `--stateful`, excludes `--proxy`) moves the
CRUD store into SQL via `Bun.SQL`: a bare file path or `sqlite://` URL for
sqlite, or a `postgres://`/`postgresql://` URL for Postgres (any other
scheme exits `2`). State survives restarts and is **shared cross-process** —
every request reads through to the database (no cache), and writes are
single-statement upserts, so last write wins. The boot line gains
`(state: sqlite)` or `(state: postgres)`.

The table is created idempotently at open and its shape is a **public
contract** — assert on it from pipelines or anything else that speaks SQL:

```sql
CREATE TABLE IF NOT EXISTS crust_mock_state (
  collection TEXT NOT NULL,   -- the collection path template, e.g. '/api/things'
  id         TEXT NOT NULL,   -- the entity id (stringified)
  doc        TEXT,            -- sqlite: JSON text | postgres: JSONB
  updated_at TEXT NOT NULL,   -- sqlite: ISO 8601 | postgres: timestamptz DEFAULT now()
  PRIMARY KEY (collection, id)
)
```

`doc` is always the **bare** entity (envelopes stripped). With the `sql`
builtin (one item per row; `DATABASE_URL=sqlite://./mock.sqlite` works —
`Bun.SQL` handles sqlite URLs):

```crust
# sqlite
sql "SELECT json_extract(doc, '$.name') AS name FROM crust_mock_state WHERE collection = '/api/things' AND id = '$TID'" | assert (r => r.name === "Crusty")
# postgres
sql "SELECT doc->>'name' AS name FROM crust_mock_state WHERE collection = '/api/things' AND id = '$TID'" | assert (r => r.name === "Crusty")
```

`--seed <file.json>` (implies `--stateful`, excludes `--proxy`) inserts boot
data. The file maps collection templates to entity arrays:

```json
{ "/api/things": [ { "id": "seed-1", "name": "Seeded Thing" }, { "name": "No Id — gets a uuid" } ] }
```

Seeding is **empty-only and restart-safe**: collections that already have
rows are skipped entirely (a persistent store's accumulated state is never
clobbered — re-booting with the same seed neither duplicates nor resets).
Seeded collections count as written, so their lists serve the seeded data
instead of spec examples. Unknown collection keys (no matching route) print
a boot warning and are skipped; an unreadable or invalid seed file exits
`1`. The boot line gains `(seeded N)` with the number of items actually
inserted.

#### Failure injection (`PUT /__crust/override`)

The mock can be **armed to fail** — for the case where the *app under test*
owns the request, so no test-controlled header can select an error response
(the app talks to the mock exactly as it would to the real upstream):

```bash
# arm: the next POST /v2/push/send whose body contains this fixture's uuid
# answers 429 once, then the normal mock returns
curl -X PUT :4000/__crust/override -d '{
  "method": "POST", "path": "/v2/push/send", "status": 429,
  "body": {"errors": [{"code": "RATE_LIMIT"}]},
  "times": 1, "match": {"bodyContains": "d4c1…-my-fixture-uuid"}
}'
```

`{method, path, status}` are required (`path` is the exact request pathname);
`body` (string → raw, object → JSON), `contentType`, `times` (consume after
N matches; armed until cleared when omitted) and `match.bodyContains` are
optional. `match.bodyContains` + `times: 1` is the concurrency story: a
fixture running under `--threads` arms a failure scoped to a unique value it
puts in its own request body, so sibling fixtures never race it. First
armed match wins; an armed override beats `--validate` and `--stateful`
(a simulated 429 answers 429 no matter how valid the request was).
`GET /__crust/override` lists what's armed, `DELETE` clears everything.
Mock mode only — in `--proxy` mode the upstream is real and overrides are
never consulted.

#### Request validation (`--validate`)

Opt-in: by default the mock accepts anything (existing suites may rely on
that). With `--validate`, every matched request is checked against the spec
before any mock/stateful handling; violations answer `422` with header
`x-crust-validation: request` and body
`{"error": "request validation failed", "violations": [...]}` — each
violation carries `pointer` (JSON pointer into the body, or the param name),
`rule`, `message`, `expected`/`received`, and `location`
(`body`/`path`/`query`). Composes with `--stateful`: an invalid POST returns
`422` and creates nothing.

A **Swagger 2.0 document's body is validated too.** 2.0 has no `requestBody` — it
declares the body as a parameter with `in: body` — and the conversion used to drop
that parameter, so `--validate` on a 2.0 spec had no body to validate at all. What
that looked like, measured against a schema requiring `name`: `POST /widgets` with
`{"size":"nope"}` was answered with the documented `201`, and so were `"a string"`
and `{}`. Now it answers `422` carrying `missing required property 'name'` and
`expected integer, got string`, while a valid body still gets its documented `201`
and its synthesised response. The media type comes from `consumes`, operation-level
first and JSON preferred; a declared non-JSON type is carried as declared, so a
form body stays a form body and is still not validated (below). That is 1,528 specs
of the APIs-guru corpus and 10,870 operations — a third of it, every one Swagger 2.0.
The exception is `GET` and `HEAD`, where a body is not something a request can carry (just
below): 9 specs declare one there, 12 of them required. Those parameters stay exactly where
they were.

A **`requestBody` on `GET` or `HEAD` is never enforced**, in any dialect. No client can deliver
that body: `fetch` refuses to build the request (`fetch() request with GET/HEAD/OPTIONS method
cannot have body.`), and Bun discards one a raw client sends anyway — measured through
`Bun.serve`, a `GET` arrives with `content-length: 13` and `arrayBuffer()` reads 0 bytes. So
`required: true` on a `GET` is a constraint nobody can satisfy, and crust does not report it.
What that cost, on a corpus spec: `trakt.tv`'s `GET /shows/{id}/progress/collection` documents a
required body and a `200`, and `--validate` answered every GET to it `422 request body is
required but absent` — the well-formed ones included, since no client can satisfy that
requirement. It answers the documented `200` now. The corpus does this 20 specs and **270
operations** deep (openapi 3.0.0: 245 ops / 12 specs; 3.0.3: 23 / 6; 3.0.1 and 3.1.0: 1 each),
and 10 of those operations are `required`, across 7 specs — those 7 are the ones that had been
refusing every GET. The rule is "you cannot *require* a body on these two methods", not "bodies
on `GET` are ignored": a body that does arrive is still validated against its schema.

What is checked: path/query parameters (string values are coerced to the
declared `integer`/`number`/`boolean` type first; path params are
percent-decoded before validation; `header`/`cookie` params are skipped),
required query params, `requestBody.required` (`required-body`),
unparseable JSON bodies (`json-parse`), and JSON body schemas. Query arrays
accept the exploded form (`?tag=a&tag=b`), plus the comma-joined form
(`?tag=a,b`) when the spec says `explode: false` (form style); other
serialization styles pass unchecked. The schema
walker supports `type` (incl. the 3.1 `["string","null"]` array form),
`required`, `properties`/`items`, `enum`, `nullable`, `anyOf`/`oneOf` (pass if
any branch passes), `allOf`, `format` (`uuid`, `email`, `date`, `date-time`,
`uri`), `pattern` (compiled with the `u` flag so Unicode property escapes such as `\p{L}` mean what they say, falling back to plain compilation for the identity escapes `u` mode bans, e.g. `\/` in ARN patterns), `minLength`/`maxLength`, `minimum`/`maximum` (incl. both
`exclusiveMinimum`/`exclusiveMaximum` forms), and `minItems`/`maxItems`. A union violation NAMES the branch it is describing — `closest (branch #1 Quote) failed: …` — because "closest" means the branch with the fewest errors, which is often not the one the body was built from; without the name the failure reads as being about a variant nobody chose.

An operation that documents **no `responses` object at all** (3.1 makes it optional) has nothing to conform to, so no status is reported as undocumented for it — reporting one would be inventing a violation.

The governing rule: **a schema the walker can't judge validates
successfully** — unknown formats, uncompilable patterns, unresolvable or
cyclic `$ref`s, and unsupported keywords (`not`, `uniqueItems`,
`multipleOf`, …) never produce a violation, so extra properties are never
rejected **unless you pass `--strict`**. Non-JSON request bodies (multipart,
form) pass untouched.

`--strict` (implies `--validate`) enforces a **literal
`additionalProperties: false`**, and only at object nodes the walker can
fully judge: a node whose schema also carries `allOf`/`anyOf`/`oneOf`
siblings or `patternProperties` stays exempt, and inside an `allOf` branch
the check is suppressed at that instance position — sibling branches may
legitimately contribute the "extra" properties (the OpenAPI allOf-merge
idiom; enforcing there is the classic validator false positive). Inside
`anyOf`/`oneOf` branches it applies (each branch is a self-contained
alternative, so an extra key just fails that branch's selection), and it
applies again to deeper standalone objects inside any branch. The
object-form `additionalProperties: {schema}` stays unenforced. Violations
use `rule: "additionalProperties"` with the offending key in the pointer.

The implication is enforced by the shared server API, not just CLI parsing:
`startServer({ …, strict: true })` validates requests even when `validate`
is omitted or false. MCP's `crust_mock_server_start` has the same contract;
its listing reports the effective `validate, strict` modes.

It stays opt-in because most specs never ask for it: of the 4,138 APIs-guru specs,
**157 (3.8%) declare `additionalProperties: false` somewhere**. Swept under `--strict`,
those 157 produce 141 `additionalProperties` violations across 16,321 responses — and
**every one is a spec-supplied EXAMPLE carrying a property its own schema forbids**, not a
body crust synthesised. Corpus-wide `--strict` adds 145 violations and moves the
residue not at all. A `--strict` rejection is that spec's own contract being honoured;
the exemptions above are what keep it from inventing one.

#### Validation proxy (`--proxy <upstream>`)

Puts the spec in front of a **real** backend: every request is forwarded to
the upstream (hop-by-hop headers stripped, 3xx passed through untouched) and
the upstream's response is returned as-is — while both directions are
checked against the spec and violations are **recorded, never enforced**.
Responses are checked for documented status (exact key, then `NXX` range,
then `default` — miss records `undocumented-status`), documented
content-type, and JSON body schema conformance. Requests that match no
documented operation are forwarded anyway and recorded as
`undocumented-operation`. An unreachable upstream answers
`502 {"error": "upstream unreachable", ...}` and is *not* recorded — infra
failures aren't spec violations.

Inspect findings at `GET /__crust/violations`
(`{count, dropped, violations}`; capped at 1000 in memory, oldest dropped)
and clear them with `DELETE /__crust/violations`; `--report <path>` also
appends every violation as one NDJSON line as it happens. Each recorded
violation adds `ts`, `direction` (`request`/`response`), `method`, `path`,
`template`, and (response side) `status` to the fields above. Per-request
log lines gain a ` [N violation(s)]` suffix. `--proxy` implies validation of
both directions (`--validate` alongside it is accepted, redundant) and is
mutually exclusive with `--stateful`. `--strict` composes with `--proxy`:
the additionalProperties check then applies to both request and response
bodies — recorded, never enforced, like every proxy-mode violation.

Turn the findings into a gate. The decode stage is required — an HTTP stage
hands over the response object, so `.violations` is `undefined` without it:

```crust
GET :4000/__crust/violations | (r => r.json()) | (v => v.violations.filter(x => x.direction === "response")) | assert (a => a.length === 0)
```

```bash
mock-server --swagger ./openapi.yaml --port 4000 --validate
mock-server --swagger ./openapi.yaml --port 4000 \
  --proxy http://localhost:8080 --report violations.ndjson
```

#### test-fixture stress mode (`--count`) and randomized inputs

`--count N` runs every matched fixture N times. Combined with `--threads`, you get concurrency + volume. When `N > 1` the report adds a stress block per fixture: `p50`, `p95`, `p99`, mean, min, max, plus the status-code distribution. Each result is tagged with its `iter` index so failures point at the offending iteration.

To vary inputs across iterations, use thunks in `input` together with the
`random` helper. This example is `stress.crust.ts` at the Crust source-checkout
root; elsewhere use a reviewed relative helper or Bun builtins. The compiled
executable does not expose a `crust/testFixture/random` package import.

```ts
import { random } from "./src/testFixture/random";

const userIds = [1, 2, 3, 4, 5, 6, 7, 8];

export default {
  input: {
    url: () => `http://localhost:3000/users/${random.choice(userIds)}`,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: () => JSON.stringify({
      name: random.string(8),
      age: random.int(18, 99),
      tier: random.weighted([["free", 7] as const, ["pro", 3] as const]),
      id: random.uuid(),
    }),
  },
  output: { status: (s) => s < 500 },
};
```

```bash
test-fixture --target stress.crust.ts --count 1000 --threads 32 --out report.json
```

Helpers: `random.int(min, max)`, `random.float(min, max)`, `random.bool(p?)`, `random.choice(arr)`, `random.from(iter)`, `random.weighted([[v, w], ...])`, `random.string(len, alphabet?)`, `random.uuid()`, `random.shuffle(arr)`.

Fixture `input` is forwarded to fetch after field resolution; unlike the
object-to-HTTP pipeline stages, it does not automatically JSON-encode bodies
or add a content type. Zero-argument thunks are resolved on both sides;
input functions with arguments receive context, while output functions
with arguments are matchers.

### verify-web-links

Crawls a site from its sitemap, verifies every link is reachable, and optionally diffs Open Graph / meta tags against `.crust.ts` fixtures. The site-health counterpart to `test-fixture`. Uses Bun's built-in `HTMLRewriter` for link and social-meta extraction.

```bash
# Direct sitemap
verify-web-links --site-map-url https://example.com/sitemap.xml

# Auto-discover from robots.txt → /sitemap.xml
verify-web-links --base-url https://example.com

# Full SEO sweep: crawl + meta + OG image checks
verify-web-links --base-url https://example.com --fixtures meta/*.crust.ts

# Sitemap-only (no recursion into internal links)
verify-web-links --site-map-url ./public/sitemap.xml --no-recurse
```

Flags: `--site-map-url <url-or-path>` or `--base-url <url>` (one required, mutually exclusive); `--fixtures <glob>` (optional `.crust.ts` meta fixtures); `--concurrency N` (default `4`); `--timeout ms` (default `10000`); `--user-agent <s>`; `--max-depth N` (default `5`); `--no-recurse` / `--no-anchors` / `--no-redirect-warnings` to opt out of those checks; `--include-external` to status-check off-origin links (never recursed); `--exclude <substring>` (repeatable) to skip URLs containing the substring — for subtrees that redirect by design, like a WooCommerce `/checkout/` or `/wp-admin/`; `--max-pages N` to stop after N URLs (the report counts what was left unchecked — a safety valve for crawls that explode into e.g. WooCommerce filter URLs; default `0` = unlimited); `--no-progress` to silence the 5-second progress heartbeat on stderr; `--json` for a machine-readable report on stdout (a failing run also writes the fix-list to stderr, so a redirected artifact still leaves the log readable); `--strict` to fail (exit 1) unless **every discovered link was checked** — see below.

**Discovery must finish before crawling.** Every child of a sitemap index
and every `Sitemap:` declaration in robots.txt must load and contain URLs.
An unreadable or empty declared sitemap fails with exit 2; a healthy sibling
cannot hide it, even without `--strict`. Cycles and branches exceeding 32
sitemap documents fail explicitly. Missing conventional roots (HTTP 404/410)
can fall back from `/sitemap.xml` to `/sitemap-index.xml`; an existing root's
failure or a broken child is not a probe miss. Discovery failures name the
source on stderr and do not emit a partial JSON success report.

By default, all four verification behaviors are on: 2xx status, recurse into internal pages, validate `#fragment` targets against element ids on the destination page, and flag any 3xx redirect chain (often a sign of stale internal links). Each `og:image` URL is fetched and its content-type asserted to start with `image/`.

**Every failure names its source (new in 0.3.6).** Failures are one per failing
*target*, and each answers "which page did I find this on, and which element":

- `sources[]` — every link that pointed at the failing target, as
  `{fromUrl, kind, href}` (`kind` is the element: `a`, `img`, `script`, `link`,
  `iframe`, `og-image`). In the text report each prints as an indented
  `from <page> (<kind>)` line under the failure; `--json` carries the full
  array. A broken URL linked from fifty pages is still **one** failure with
  fifty sources — `totals.failures` and the exit codes are unchanged.
  `kind: "sitemap"` means the URL arrived as a sitemap `<loc>` with no page
  linking it; the sitemap URL is named as `fromUrl` rather than the source
  being omitted.
- `meta` — structured `{key, expected, actual}` for `meta-mismatch` findings
  (`meta-fixture-no-page` carries `key: "fixture"`).
- **Fix-list** — every failing run ends with the aligned triple section: one
  line per (page, element, broken-thing) triple, nothing else. A text run
  prints it at the end of stdout. Under `--json` the report owns stdout, so
  the **same table** (same columns, same rows) is written to **stderr** —
  added in 0.3.7, because the CI shape is `--json > report.json`, and a failing
  run that redirected its artifact used to leave the log saying nothing but
  "exited with 1". A clean run prints no fix-list on either channel. Exit codes
  are unchanged, and the structured `sources`/`meta` fields still carry the
  same facts for machines.

```text
verify-web-links: 3 page(s), 1 asset(s), 3 failure(s)

  [broken-link] 1
    http://localhost:47831/broken  — HTTP 404
      from http://localhost:47831/page-a (a)
      from http://localhost:47831/page-b (img)
  [meta-mismatch] 1
    http://localhost:47831/page-x  — meta.og:title: expected "Page X — Wrong Title", got "Page X — Real Title"
  [missing-anchor] 1
    http://localhost:47831/page-x#ghost  — #ghost not found on http://localhost:47831/page-x (from http://localhost:47831/page-a)
      from http://localhost:47831/page-a (a)

  fix list
  page                           element        broken link / diff
  http://localhost:47831/page-a  a              http://localhost:47831/broken
  http://localhost:47831/page-a  a              http://localhost:47831/page-x#ghost
  http://localhost:47831/page-b  img            http://localhost:47831/broken
  http://localhost:47831/page-x  meta:og:title  got "Page X — Real Title" (expected "Page X — Wrong Title")
```

The `detail` prose is unchanged from v0.3.5 — the structured fields are purely
additive, so nothing that parsed the old report breaks.

A page is crawled when crust can read it as a HTML document: when the content-type says so
(`text/html` or `application/xhtml+xml`), or when the declaration says otherwise but the document
itself begins `<!doctype html>` / `<html`. That second case is printed — `N page(s) had to be
recognised from their body or an xhtml content-type` — because the server is mislabelling its own
pages, and crust following them anyway is not the same as the run being healthy. A page-shaped
document that is *neither* (a JSON API response that ended up in a sitemap) is **not** crawled: its
`<a href>` strings are data, not links. It is counted in `totals.unparsedPages`, which makes
`totals.complete` false — a link graph crust could not read is never reported as a clean one.

`totals.complete` is the machine-readable version of "nothing was left unchecked": false when
`--max-pages` cut the crawl short, when a `#fragment` link pointed at a page crust never parsed, or
when `unparsedPages` is nonzero. **In CI, prefer `--strict`**, which turns that same fact into exit
1 — you cannot wire the check up as a pipeline stage, because a builtin runs on its own line:
`verify-web-links --json | assert (r => r.totals.complete)` is refused outright. Reading the JSON
from a shell instead works, but only ever checks what you remembered to look at:

```bash
verify-web-links --base-url https://example.com --strict --max-pages 500
```

Meta fixtures use the same `.crust.ts` default-export pattern as `test-fixture`. Predicates (single-arg functions) work on any value:

```ts
// site/about.meta.crust.ts
export default {
  url: "https://example.com/about",
  meta: {
    title: "About Us",
    description: (d: string) => d.length > 50 && d.length < 160,
    "og:title": "About Us",
    "og:image": (u: string) => u.endsWith(".png") || u.endsWith(".jpg"),
    "twitter:card": "summary_large_image",
  },
};
```

```bash
verify-web-links --base-url https://example.com --fixtures site/*.meta.crust.ts
```

Fixture `url`s are matched **URL-normalized**, not byte-for-byte: `https://example.com` and `https://example.com/` are the same page, host case and default ports don't matter. A trailing slash on a non-root path stays significant — `/login/` and `/login` are different pages.

Exit codes: `0` all clear, `1` verification failures (broken links, missing anchors, redirect chains, OG image issues, meta mismatches) — or, with `--strict`, a run that finished having left discovered links unchecked, `2` bad args / unreachable sitemap.

### logs — interactive log searching

`logs` holds a live source open and buffers its recent past, so you can
**iterate on filters without restarting the tail**. Each line typed at the
`logs>` prompt is an ordinary pipeline fragment — the whole shell grammar is
the query language — run first over the buffered history (retro), then over
the live stream until Ctrl-C:

```bash
logs tail -n 0 -F app.log            # follow a file (globs work too)
logs procs({web: "bun run dev", api: "bun api.ts"})   # hold a process group
logs docker logs -f my-container     # any shell command's stdout
logs --buffer 50000 tail -F big.log  # deeper history (default 10k, cap 1M)
```

A session:

```
logs> grep ERROR                     # matches from the buffer, then live ones
-- live --
^C
logs> json on
json: on — string items parsing to JSON objects/arrays reach queries parsed
logs[json]> filter (e => e.level >= 40) | stats --every 5
-- live --
^C
logs[json]> search timeout
search: 2 matching item(s) of 4211 buffered
logs[json]> buffer 50000
buffer: resized 10000 → 50000 (kept 4211 item(s))
logs[json]> exit
```

Rules of the road:

- **A fragment runs twice** — once over the buffer snapshot, once over the
  live stream — so side-effecting stages fire twice: append with `>>`, not
  `>`, and know that a `POST` fragment re-sends buffered matches.
- **Ctrl-C once** ends the live view *gracefully*: the stream finishes, so
  terminal stages flush — a query ending in bare `stats` prints its summary
  exactly then. **Ctrl-C twice** hard-cancels a stuck query. The session
  survives both; `exit` or Ctrl-D tears down the held source (procs get the
  SIGTERM→SIGKILL escalation).
- The live view is a bounded queue (1024): if a query can't keep up, the
  oldest pending items are dropped and the drop count is **reported**.
- Query errors print and re-prompt; they never kill the session or the
  held source. `clear` empties the buffer; `buffer` shows usage; `help`
  lists everything. Up-arrow recalls earlier queries.
- **`json on`** parses at *query time*: a string item that parses to a JSON
  object/array reaches your lambdas parsed; everything else — plain text,
  strings parsing to primitives (`"42"` stays a string), non-string items —
  flows through **unchanged and counted out loud** (`json: 3 of 4211
  buffered item(s) stayed raw`). The ring always stores raw items, so
  `json off` is an instant lossless revert, and a mixed stream can neither
  crash a query nor silently lose lines — which is why this replaces the
  old `(l => JSON.parse(l))` idiom (that lambda throws on the first
  non-JSON line; it remains available as the general mechanism). When a
  buffer looks like NDJSON, the session *suggests* `json on` once — it
  never auto-enables, because silently changing the item type under a
  lambda you already typed would be a false picture.
- **`search <text>`** is the instant look: fixed-substring match over the
  buffer only (via each item's rendered form, so it works on `procs`
  objects too), matches highlighted, and a count that **always prints —
  zero included**. No live view, no Ctrl-C needed. For regex,
  case-folding, or live matching, run a `grep` query.
- **`buffer N`** resizes the window live, keeping the newest items — so a
  too-small buffer can be widened *without* restarting the session and
  losing the held source's history. Shrinks report what was discarded.
- `procs` items are `{proc, stream, line}` **objects** — `(l => l.line)`
  extracts text, `filter (l => l.proc === "web")` selects a stream.
- Fragments end in shell stages, so pretty-rendering is just another
  stage: `grep api_request | pino-pretty --colorize --singleLine`
  pretty-prints the buffered past AND the live stream (`--colorize`
  forces ANSI through the pipe; local `node_modules/.bin` is on PATH, so
  no prefix needed). For `procs` sources, normalize the object first —
  see the pino-pretty recipe in [Log mining](#log-mining).
- The `logs` line itself takes no pipes or redirections (put a complex
  command in a script); interactive-only — with piped stdin use
  `cmd | crust -c 'stdin | …'` instead (exit 2 points you there).

Non-goals, stated plainly: `logs` is interactive by construction — piped
data goes to `cmd | crust -c 'stdin | …'`, and the non-tty refusal (exit 2)
tells you so. The buffer is an in-memory ring — 10k items by default, 1M
hard cap, not indexed scrollback (that's lnav's job); `buffer` shows how
much history has scrolled past, `buffer N` resizes without restarting the
source. Items flow as line-items through one formatter, not bytes — when
byte-exact fidelity matters, pipe real binaries together outside crust.
Per-line JS lambdas will not match angle-grinder-class throughput; the
native `grep` stage covers the hot filter path, and `logs` optimizes for
iterating without restarting the source, not GB/s. And there is no
Ctrl-Z/fg/bg — crust is not a shell, and a suspended session would silently
gap the buffer while looking live, which is exactly the false picture
`logs` refuses to paint.

### site

Native and loaded crust execute the site generator:

```bash
crust site build ./site.config.ts
crust site dev ./site.config.ts
crust site --help
```

The compatible installed `@lariocpt/crust-site` belonging to the config's owning
package/workspace wins, including supported hoisted workspaces. Shell cwd
does not choose the package. A declared but missing, broken or incompatible
project installation is an error, **never bundled fallback**. Only loaded
uses bundled site when no project site is selected; native reports the
missing optional peer. Commands never install packages. Pin a local site
for editor types and reproducible CI.

Engine, config and layouts share one canonical site instance. Do not mix
copies of the branded HTML API. Browser asset imports resolve separately;
the narrow site API bridge does not expose loaded's private dependency tree
to arbitrary user imports. Project code is trusted, not sandboxed.

Compiled core and legacy mongo retain an honest redirect (exit 1, help 0).
The standalone site package is also available under Bun:

```bash
bunx @lariocpt/crust-site build ./site.config.ts    # render the site
bunx @lariocpt/crust-site dev                       # dev server, rebuilds on change
```

`crust --check 'site build'` validates argument shape, not dependency
availability or build success. Unknown flags and subcommands are refused.
Windows support
means this package, not the binary: `@lariocpt/crust-site` runs under Bun on Windows;
the prebuilt crust binaries stay linux/darwin-only.

### Built-in functions

Crust ships a small set of `crust.fn`-registered helpers. They work as both pipeline stages (`echo … | base64`) and one-shot sources (`base64 hello`). User-defined `crust.fn(...)` calls in `init.ts` override these by name.

Each builtin answers `-h`/`--help` with its usage screen and exit 0 — **at parse time, before any stage runs**, so `http … | sql --help` prints usage without making the request. The scan stops at `--`, so `base64 -- --help` encodes the flag, and a value that arrives through the pipe is never an option (`echo --help | base64` encodes it). A `crust.fn` override of the name keeps its handler's own argument handling — `--help` is just another argument to it.

| Function | Usage |
|---|---|
| `base64 [-d \| decode] [-f \| --file <path>] [-o \| --out <path>] [--]` | Encode (default) or decode **text**. `echo hi \| base64` → `aGk=`; `echo aGk= \| base64 -d` → `hi`. Shadows `/usr/bin/base64`, which takes the same argument and encodes the **FILE** — see below. Options are only ever what you typed: `-d` arriving as a piped *item* is data. A dash you did not define is refused, never encoded. `-f`/`--file <path>` reads a file's bytes, `-o`/`--out <path>` writes the result to a file. Decoding checks its input: a character outside `A-Za-z0-9+/=`, `-`/`_`, and whitespace is an error, not mojibake. |
| `salt [bytes] [hex\|base64\|base64url]` | Cryptographically random bytes. Defaults: 16 bytes, hex. `salt 32 base64`. Mid-pipeline it emits one salt per item and the byte count is the argument that *trails* the item — `lines users.csv \| salt 16` — because the item takes the first slot in any registered function; a bare `\| salt` refuses to guess. |
| `jwt sign \| verify \| decode --secret <s>` | HS256 JWT. Reads `$JWT_SECRET` if `--secret` omitted. Item can be a JSON string (sign) or a token (verify/decode). |
| `bundle <entry> [--outdir \| --outfile \| --minify \| --sourcemap \| --target=bun\|browser\|node]` | Wraps `Bun.build` for one-shot bundling. With `--outfile`, writes the first artifact and returns `{outfile, bytes}`. |
| `sql "<query>" [params…]` | Runs a SQL query via Bun's SQL client using `$DATABASE_URL`. **Streams one item per row in both positions** — as a source and mid-pipeline. **The query is always the one you wrote on the line**, whatever the upstream item is; mid-pipeline that item **binds as the first parameter** when the line declares none, so `range(1,1) \| sql "SELECT … WHERE id = ?"` queries id 1 and `"beta" \| sql "SELECT … WHERE name = ?"` queries `'beta'`. An explicitly declared parameter still wins. |
| `mongo "<expr>"` | Runs an expression on a live `db` handle against `$MONGODB_URI` (or `$MONGO_URL`), database from `$MONGODB_DB` or the URI path. **Streams one item per document** — a cursor (`find`/`aggregate`) is drained with `toArray()`; a write yields its result object as one item. Shell sugar works: `db.users.find({active: true}).limit(10)` (the driver's `db.collection("users")` shape is proxied for you). Mid-pipeline the upstream item binds as `item` — `read docs.json \| (s => JSON.parse(s)) \| mongo "db.users.insertMany(item)"`. **Needs the mongo-bundled binary**: install `@lariocpt/crust-mongo` (or `install.sh crust-mongo`); the clean binary says so and exits 1. |
| `wait <target> [--timeout <dur>] [--interval <dur>] [--probe-timeout <dur>]` | Blocks until a target answers, then emits `{target, ready, ms, attempts}`. Target: `:3001/health` / `http(s)://…` (ready = any 2xx) or `port:5432` (TCP connect). **A bare `:3000` probes `/`** — a spec-driven server (mock-server, most APIs) has no root route, so it 404s forever and `wait` burns the whole timeout on a server that is already up: point it at a real path, or use `port:3000`. Durations like `300ms`/`30s`/`2m` (defaults 30s / 500ms). `--probe-timeout` caps each probe (default `min(interval*4, 2s)`) — raise it for slow-to-accept targets. Not ready in time → error, exit 1 — CI-friendly. |

**`base64` shadows a real command, and the two disagree about its argument.**
`/usr/bin/base64 in.ts` encodes the file; crust's `base64 in.ts` encodes the five
characters of the path (`aW4udHM=`) — because every crust verb in this section takes a
*value*, and the pipeline that puts a value in front of it (`echo … | base64`) has no
filenames in it. That is not a bug to auto-detect away: deciding by "does this string
exist on disk" would make `read list.txt | base64` encode text or a file depending on the
caller's cwd. So the text stays the default, the file is an explicit `--file`, and when a
typed operand *is* a file the shadow is called out on stderr (stdout is unchanged) with the
`--file` that means what the reader wanted.

`--file` is also the only binary-safe route. `read logo.png | base64` decodes the file as
UTF-8 on its way through the pipeline, so every invalid byte becomes U+FFFD: measured on a
26-byte PNG, `77+9UE5H…` where `base64 -w0 logo.png` gives `iVBORw0KGgo…`. `--file` reads
bytes and `--out` writes them, which is what you want for an image, a zip, or a key:

Examples:

```bash
echo hello | base64                                  # aGVsbG8=
echo "QmVhcmVy" | base64 -d                          # Bearer
salt 32 base64                                       # random 32-byte token

# A FILE's bytes (coreutils' meaning) — the only binary-safe route
base64 --file logo.png                               # bytes in, base64 out
base64 --file logo.png --out logo.b64                # …to a file: a fn stage has no redirect
base64 --file logo.b64 -d --out logo-copy.png        # …and back, byte for byte
printf '%s' -d | base64                              # LWQ= — an item is data, never an option

# Sign + verify a JWT
jwt sign '{"sub":"42"}' --secret k                   # eyJhbGciOiJIUzI1Ni…
echo eyJhbGciOiJIUzI1Ni… | jwt verify --secret k     # { sub: "42" }

# SQL as a streaming source — pipe rows downstream
sql "select id, email from users limit 5" | (r => r.email)

# Mid-pipeline — the piped value is a PARAMETER, never the query. Handy when
# the value only exists upstream (and it stays a parameter even when the row
# it came from is a string).
range(2,2) | (n => "beta") | sql "SELECT name FROM t WHERE name = ?" | assert (r => r.name === "beta")

# Block a CI step until the app is up (exit 1 if it never is)
wait :3001/health --timeout 30s

# Bundle in one shot
bundle src/index.ts --outfile dist/app.js --minify

# Per-function usage — answered at parse time: exit 0, nothing runs
base64 --help
```

Note: function-as-source now **flattens Array return values** — `fn` returning `[a, b, c]` emits three items, not one array. This makes `sql "..."` and similar row-yielding sources compose naturally with downstream lambdas.

---

## MCP server (`crust mcp`)

`crust mcp` speaks the **Model Context Protocol** over stdio — JSON-RPC 2.0,
one message per line — so an MCP-capable agent (OpenCode, Claude Code, Codex,
Cursor, …) drives crust directly instead of fumbling a shell. Every capability
has access through the advertised tools; `crust_run_line` exposes general
grammar, while dedicated tools have their own argument schemas.

It is a whole-process **mode**, not a REPL builtin: the MCP host owns stdin
and stdout. Running `crust mcp --help` prints the contract; a `mcp` line at
the REPL refuses with that explanation rather than sh's misleading 127.

Register it using the particular host's settings. For hosts using
`mcpServers` (for example Claude-style configuration):

```bash
# { "mcpServers": { "crust": { "command": "crust", "args": ["mcp"] } } }
```

VS Code uses a different schema (`.vscode/mcp.json` per workspace, or the
user-level MCP settings) — the `mcpServers` shape above silently fails there.
The VS Code form, and its two verified traps:

```bash
# { "servers": { "crust": { "type": "stdio", "command": "/ABS/PATH/to/crust", "args": ["mcp"] } } }
```

1. Prefer an **absolute executable path** when the GUI host's `PATH` differs
   from your shell. A bare `"crust"` works only if that host can resolve it;
   otherwise it fails with an error such as `spawn crust ENOENT`.
2. Each host/extension has its own registration and tool-exposure policy.
   A server available to Copilot is not automatically registered with another
   agent. Code - OSS/VSCodium also needs an MCP-capable host extension.

New grammar is available through `crust_run_line` when the installed binary
supports it. Dedicated named tools still need their wrapper/schema to expose
new arguments; lexer support does not automatically create new MCP tools.

Verify by hand — the transport is just lines on stdin, so `printf | crust mcp`
is a real smoke test (initialize, then `tools/list`):

```bash
printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}\n{"jsonrpc":"2.0","method":"notifications/initialized"}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n' | crust mcp
```

### Two execution planes

| Plane | Tools | State |
| --- | --- | --- |
| **One-shot** | `crust_run_line`, `crust_check_line`, `crust_test_fixture`, `crust_test_pipes`, `crust_gen_fixtures`, `crust_verify_web_links`, `crust_load_run` | a fresh crust child per call; accepted overrides apply only to that call, never a persistent session |
| **Lifecycle** | `crust_mock_server_start/stop/list/violations`, `crust_procs_start/stop`, `crust_logs_open/query/close` | held in the server across calls; every held job dies when the server exits |

Read each tool's schema: `crust_check_line` accepts only `line` and uses a
fixed 15s watchdog. `crust_gen_fixtures` and `crust_verify_web_links` accept
`cwd`/`timeout_ms`, but not `env`. The run-line, test, and load tools accept
per-call `env` overlays on the inherited environment, not a replacement.
Generator `parameterValues`, `resolveParameter`, and `expectations` belong
in its setup module, not top-level MCP arguments. Generation deletes and
recreates `out`; review the manifest's omissions before any separate execution.

`crust_run_line` runs ordinary crust grammar — the same `|`-stages, lambdas
and builtins as `crust -c`. `crust_check_line` is `--check` over MCP: it
parses without running, so generated crust can be validated before it costs
a run. The lifecycle tools mirror the `mock-server`, `procs` and `logs`
builtins — a mock server or dev runner started by one call is still serving
on the next, and the query tools iterate on the buffered past with pipeline
fragments exactly like `logs>`.

### Tool classes — side effects up front

The `initialize` handshake carries this taxonomy in `instructions`, so an
agent sees it before the first call (v0.3.6):

| Class | Tools | What it touches |
| --- | --- | --- |
| **Static check** | `crust_check_line` | launches a syntax-check child; may launch `sh -n`; does not execute supplied stages, read their data files, or send their requests; does not validate TypeScript fixture contents |
| **Execution** | `crust_run_line`, `crust_test_fixture`, `crust_test_pipes`, `crust_gen_fixtures` | arbitrary stages with real side effects — target approval, credentials, writes and cleanup remain the caller's responsibility per repo policy |
| **Network / load generation** | `crust_verify_web_links`, `crust_load_run` | bounded generation against the network — approved non-production targets only |
| **Long-lived resources** | `crust_mock_server_*`, `crust_procs_*`, `crust_logs_*` | held by the server process; die when it exits |

**Teardown has three tiers; stopping local resources is not data cleanup:**

1. **Local processes** — `crust_procs_stop` (and server exit) kill the
   supervised process groups whole: SIGTERM→SIGKILL, grandchildren included.
2. **Mock-server sessions** — `crust_mock_server_stop` closes the listener and
   releases the port. `--state` files and databases are application data: they
   stay on disk.
3. **Application data** — teardown does not delete remote/backend resources or
   application data. Execution tools can create, change, or delete that data;
   stopping their local processes does not undo it. A container a proc started,
   a row it wrote, or a queue it filled survives local teardown; releasing it is the
   caller's job (`crust.onExit` covers scripted cleanup — see
   [Lifecycle hooks](#lifecycle-hooks)).

### Contracts, stated honestly

- **Child failure is preserved, not independently judged.** A nonzero child
  exit or killed timeout yields `isError` with its output (subject to the
  announced caps). `isError: false` is not proof of request correctness:
  timed HTTP failures are records, and proxy violations are findings to inspect
  with `crust_mock_server_violations`, not automatic tool failures.
- **Load gates are optional.** `crust_load_run` adds no assertion if `assert`
  is omitted; even an empty or all-failed measurement can exit 0. Supply
  status-first predicates before latency/rate thresholds. With an assertion,
  a tagged `empty` summary is refused. Window/final guards need `stats_every`;
  without it those keys are absent and the guarded threshold short-circuits.
  Dropped slots warn on stderr, not as an automatic failure or stats field.
- **Transport contract.** stdio JSON-RPC 2.0, one frame per line. The host
  spawns `crust mcp` once; one-shot tools spawn a fresh crust child per call
  (schema-supported overrides per call), lifecycle tools live in the server
  process and die with it. Every crust-side answer arrives as a JSON-RPC
  frame: a result or protocol error. Known-tool argument/run failures yield
  `isError`; unknown tool names and malformed protocol parameters can instead
  yield JSON-RPC errors. A host-side “unavailable tool” message alone does not
  diagnose which layer failed: check host registration/exposure and server
  frames before attributing it to Crust.
- **Output is capped per stream** (256 KB, tail-kept) and truncation is
  always announced, never silent.
- **Lifetime.** stdin EOF, SIGINT or SIGTERM tear down every held job —
  mock ports closed, `procs` process groups SIGTERM→SIGKILL'd — before the
  process exits. A stop past 10s of unwinding reports "teardown still in
  flight" rather than claiming children are gone.
- **One tool call runs at a time** (the interrupt bus is process-global), so
  concurrent queries can't fire each other's shell children.

The `crust-mcp` agent skill (installed with `crust skills install`) maps each
task to the right `crust_*` tool.

Server startup loads normal Crust config, including user `init.ts` code and
an optional `--env-file`. A syntax-only tool does not make server startup
side-effect-free. Follow repository approvals before starting the server.

---

## Editor keybindings

The line editor runs in raw mode (TTY-only). Reading from a pipe also works — it submits each `\n`-terminated line.

| Key | Action |
|---|---|
| `←` / `→` | Move cursor |
| `↑` / `↓` | History navigation — a continued line is one entry, recalled whole |
| `Home` / `Ctrl-A` | Start of line |
| `End` / `Ctrl-E` | End of line |
| `Backspace` | Delete left |
| `Delete` | Delete right |
| `Ctrl-W` | Delete previous word |
| `Ctrl-U` | Delete to start of line |
| `Ctrl-K` | Delete to end of line |
| `Ctrl-L` | Clear screen |
| `Ctrl-R` | Incremental reverse history search on a magenta `(crust-search):` line that opens **below** the one you are typing — see [Incremental history search](#incremental-history-search) |
| `\` at end of line | Continue the line: drops to a `…` prompt (no history write) and the buffer submits whole on a complete line. An unbalanced quote or an unclosed `(` continues too — see [Continuing a line](#continuing-a-line). |
| `Ctrl-C` | At the prompt: clear the line — at a `…` continuation prompt, abort the whole pending buffer (nothing runs, nothing is stored) — fresh prompt either way. **While a line runs: cancel it** — the pipeline/builtin stops (exit 130), children are killed, the prompt returns. During `fg`/`wait %N` it kills the job being waited on. In a `logs` session: end the live view (once = graceful flush, twice = hard cancel). |
| `Ctrl-Z` | **Suspend what the line is waiting on** — a crust pipeline, a builtin, a `fg`/`wait` — as a job (SIGSTOP), print its `jobs` line and hand the prompt back; `bg` resumes it. During a foreground inherit-stdio shell child it does nothing at all: see [Job control](#ctrl-z--what-it-stops) |
| `Ctrl-D` | EOF — exit if the line is empty; ignored while a line is pending at a `…` prompt |
| `Tab` | Complete `$PATH` command at start-of-stage, file path elsewhere |
| `Enter` | Submit line — or, when it ends in a continuation (`\`, unbalanced quote or `(`), hold it and drop to the `…` prompt |

### Incremental history search

`Ctrl-R` searches the history the way zsh does. The line you were typing stays
where it is and a magenta `(crust-search): ` line opens **below** it, showing
your query and the newest history entry that contains it. Typing narrows the
query, `Backspace` (or `Delete`) widens it again, and every edit restarts at the
newest match; another `Ctrl-R` walks one match further back with the query you
have. Matching is a case-insensitive substring, most recent first — not fuzzy.

What ends the search:

| Key | Result |
|---|---|
| `Enter` | **Accept**: the match moves onto the prompt line, still editable — the **next** `Enter` runs it |
| `←` `→` `↑` `↓` `Home` `End` | Accept the same way, cursor at the end of the match |
| `Ctrl-G`, `Esc` | **Cancel**: the pre-search draft comes back byte-exact |
| `Ctrl-C` | Cancel the search **only** — the clear-the-line rule belongs to the normal prompt, so what you typed before searching survives |

When nothing matches — empty history, no entry contains the query, or a
`Ctrl-R` walk has run past the oldest match — the line shows
`(crust-search): q -- no match --` and `Enter` puts **the query itself** on the
prompt line as editable text. A search never runs nothing silently, and it never
writes: the history file is untouched, and the recalled line is appended on
submit under the existing rule that skips consecutive duplicates, so `↑` still
walks the same entries. At a `…` continuation prompt the same keys work, and
accepting or cancelling leaves the pending physical line above intact — recall a
stage into the second line of a continued pipeline.

---

## Job control

One `&`, four verbs, one key. `Ctrl-C` has always cancelled the running line;
job control is the other half — stop it, start it again, wait for it.

```bash
sleep 30 &            # [1] 4242 sleep 30 — the prompt comes straight back
jobs                  # [1]+  Running    sleep 30
jobs -l               # [1]+  Running    sleep 30  (pid 4242)
kill %1               # Sent SIGTERM to job 1 (pid 4242)
wait %1               # blocks; the job's own exit code becomes the line's
```

**Backgrounding.** A trailing, unquoted `&` makes the job crust's own. Before
this, `sleep 30 &` worked only by accident: `sh` forked a grandchild, crust
forgot about it, and nothing could list it, stop it or wait for it. The job gets
its own **process group**, so a signal reaches a forking `sh`'s whole tree —
grandchildren included. Its stdin is `/dev/null`, because a background job must
not steal keystrokes from the raw-mode editor; its output stays on the terminal,
so a job's late lines interleave with the prompt as they do in any shell. A
trailing comment is not in the way: `sleep 30 & # note` is still a job.

**Job specs.** `%1` numbers count up from 1 for the session; `%` and `%+` are the
newest job; a bare number works too (`fg 2`). `jobs` marks the current one with
`+`. Finished jobs **stay listed** for the session — that is what lets `wait %1`
still report the code of a job that ended minutes ago.

| Status | Means |
|---|---|
| `Running` | alive |
| `Stopped` | suspended with Ctrl-Z |
| `Done` | exited 0 |
| `Exit N` | exited N — never shown as a pass |
| `Terminated` | died from a signal — `143` = 128+SIGTERM, `130` = 128+SIGINT |
| `Failed` | the process is gone and no exit code ever arrived |

**`jobs [-l] [%N]`** lists the table, `-l` adding the pid (and the code once
there is one). An unknown option is refused — `crust: jobs: -x is not an option`
— rather than quietly ignored, because here the flags *are* the listing.

Liveness uses signal 0, with Linux `/proc` metadata used only to recognize
zombies while awaiting their exit codes. Missing or unreadable `/proc`
(including on macOS) and permission-denied probes do not falsely mark a
live or stopped job `Failed` or disable further job-control signals.

**`fg [spec]`** resumes a stopped job and waits for it; the job's own exit code
becomes the line's, so `fg` on a job that exited 3 exits 3. **`bg [spec]`**
resumes it in the background and prints the line it became; `bg` on a job that
is not stopped is an error, not a no-op. While either is waiting, **Ctrl-C kills
the job** and returns 130 like any other foreground Ctrl-C, and **Ctrl-Z
suspends it again** and returns 148.

**`kill %N`** sends a signal — `kill %1`, `kill -9 %1`, `kill -TERM %1`, `kill %`.
Only the `%`-operand shape is crust's: `kill -9 4242` is still `sh`'s, because
crust has no opinion about a PID. The line reports the **send**, not the death.
An `sh -c` that has not `exec`'d yet holds SIGTERM pending — measured: the job
was alive on the very next line, ~3 ms later, and gone within 20 ms — and a job
that traps the signal can outlive it entirely. `jobs` is what reports verified
state, so `kill` claims only what it knows. A signal that hit nothing (a job
already reaped) is an error and exit 1.

**`wait %N`** is the job wait, and bare `wait` is a different word that stays
what it was — the readiness **stage**:

```bash
wait :3000/health --timeout 5s     # still the readiness probe, not job control
```

Waiting for *all* jobs at once is not implemented, and one name quietly meaning
two things is not going to ship either, so the operand decides whose line it is.

### Ctrl-Z — what it stops

Ctrl-Z during a crust pipeline, a builtin, or a `fg`/`wait` suspends the job:
crust SIGSTOPs the child's process group, prints the job's `jobs` line, and
returns the prompt — and `bg` picks a suspended **pipeline** back up as one unit.

```bash
range(1,3) | sleep 12              # Ctrl-Z, and the prompt returns:
# ^Z
# [2]+  Stopped    sleep 12
```

It uses **SIGSTOP, never SIGTSTP**, because SIGTSTP is not available to give:
Bun's runtime ignores it, and a child it spawns inherits that ignore across
`exec` — the same `sleep` shrugs off `SIGTSTP` and stops without complaint on
`SIGSTOP`. Measured on Bun 1.4.3 / Linux, in both the compiled binary and
`bun run`, with `susp = ^Z` and `isig` set and crust holding the terminal as
`pgid == sid == tpgid` — a plain zsh in the same pty suspends the job, crust
cannot.

Which has one visible consequence: during a **foreground inherit-stdio shell
child** — a bare `sleep 20`, or `vim`, where crust hands the real terminal over
and the editor is cooked — **Ctrl-Z does nothing at all**. The `^Z` is echoed and
the child keeps running. **Ctrl-C is the escape**: the child dies and the line
reports 130. Real terminal handoff (`setpgid` + `tcsetpgrp`) needs FFI and is not
in v0.2.

### Scripts, exit, and what outlives the session

`&` works in a `.crust` file too, and the child is deliberately kept on the
event loop. The feasibility notes said to `unref()` it; doing that let Bun decide
the process was finished at the next pending await, so `sleep 30 &` near the top
of a script **skipped every later line and exited 0**, silently. Crust exits
through `process.exit()` instead, so a running job never delays shutdown —
measured ~10 ms to exit with a 30-second job still running.

**Background jobs outlive crust**: that is what `&` means, and a `kill %N` is the
way to stop one you no longer want. *Stopped* jobs are the exception, and crust
fixes those on the way out rather than leaving them — SIGSTOP survives
reparenting and no shell resumes a process it did not stop, so an orphan left in
`T` is leaked until someone reboots. The exit says so:
`crust: resumed 1 stopped job(s) so they would not be orphaned suspended: [1] sleep 25`.

---

## Configuration (`init.ts`)

Crust loads `~/.config/crust/init.ts` on startup. The default skel registers an alias and shows how to register a custom function:

```ts
declare const crust: {
  alias(name: string, cmd: string): void;
  unalias(name: string): void;
  fn(name: string, handler: (...args: any[]) => any): void;
  prompt?: (cwd: string, gitBranch: string | null) => string;
  onBeforeStart?: () => void | Promise<void>;
  onExit?: (code: number) => void | Promise<void>;
  onSignal(sig: "SIGINT" | "SIGTERM" | "SIGHUP" | "SIGUSR1" | "SIGUSR2",
           handler: () => void | Promise<void>): void;
};

crust.alias("ll", "ls -la");
crust.alias("g", "git");

// Custom transforms via crust.fn — see "Custom functions" below.
// crust.fn("wrap", (item, l, r) => `${l}${item}${r}`);

// Custom prompt (overrides defaultPrompt):
// crust.prompt = (cwd, git) => `${cwd}${git ? ` (${git})` : ""} > `;
```

### Lifecycle hooks

Three hooks let `init.ts` react to crust's process lifecycle:

```ts
// Runs after config loads, before the first command.
// In -c mode: before the line. In REPL mode: before the first prompt.
crust.onBeforeStart = async () => {
  console.error(`[crust] session start ${new Date().toISOString()}`);
};

// Runs from the centralized shutdown path, with the resolved exit code.
// Async ok. A throwing hook logs `crust: onExit error: …` and keeps the
// original code. A direct process.exit() — including one inside an
// onSignal handler — bypasses it; so do unhandled signals and kill -9.
crust.onExit = async (code) => {
  await flushMetrics(code);
};

// Register handlers for OS signals. Multiple handlers per signal are allowed
// and all fire in registration order. The process.on listener is only
// installed on first registration for that signal, so signals you don't opt
// into keep their default disposition. Note on SIGINT: at the REPL prompt
// Ctrl-C stays inside the editor (no signal), but Ctrl-C while a line RUNS
// fires an in-process SIGINT as part of cancelling it — a registered
// SIGINT handler will observe those cancellations.
crust.onSignal("SIGUSR1", () => {
  console.error("reloading config…");
});
crust.onSignal("SIGTERM", async () => {
  await drainQueue();
  process.exit(0);
});
```

`onExit` runs from the centralized shutdown path, so it fires with the resolved code on every end of a run: the `exit` builtin, Ctrl-D at the REPL, the end of a `-c` run, and the end of a `.crust` script or piped-stdin run. Under fail-fast it fires with the failing line's own code (later lines are skipped), and a hook that throws logs `crust: onExit error: …` on stderr without changing that code. What bypasses it: a `process.exit()` called anywhere, including inside an `onSignal` handler; SIGINT and SIGTERM when no `crust.onSignal` handler is registered, which keep their default disposition and kill the process (orphaned detached stage groups run to their own end and init reaps them, so no zombies are left); and `kill -9`, which nothing can intercept. An `onSignal` handler that returns lets the run continue to its natural end, and `onExit` then fires (with 0 when the run completes cleanly). The fail-fast fire, code-preservation, and signal cases above are pinned by `tests/onexit.test.ts`.

### Custom functions

Two ways to add new pipeline stages:

**1. Globally-installed npm packages auto-dispatch.** Any package in `~/.bun/install/global` whose default export is a function becomes a stage automatically — no `init.ts` edits needed.

```bash
bun add -g slugify
crust -c 'echo "Hello World" | slugify'         # → hello-world
```

The conventions:

- The shell-line head matches the package name. Scoped packages drop the scope (`@example/cool-pkg` → `cool-pkg`).
- The package's default export (or single named function) is called as `fn(item, ...args)`. In source position (`pkg …` as the first stage) there is no item, and that slot is **absent rather than passed as `undefined`**, so `args.length` is one shorter. Measured with `export default (...args) => JSON.stringify(args)`: `crust -c 'npkg2 one two'` → `["one","two"]` (a leading `undefined` would print `[null,"one","two"]`), while `crust -c 'echo x | npkg2 one'` → `["x","one"]`. Reading the first parameter still evaluates to `undefined`, so only code that *counts* arguments — an overload on `args.length` — can tell the two shapes apart.
- Packages with a `bin` field are skipped — they continue to behave as shell commands (`prettier foo.ts` still runs the binary). To opt a binary package into stage dispatch anyway, add a `"crust": {}` field to its `package.json`.
- To select a non-default export, add `"crust": { "stage": "exportName" }` to the package's `package.json`.

Cached at `~/.cache/crust/globals.json`; invalidated automatically when the global `package.json` changes.

**2. `crust.fn(name, handler)` in `init.ts`** — for packages whose API doesn't fit the calling convention (anything with method-dispatch like chalk, anything that needs setup), and for ad-hoc helpers:

> **Under the released binary, an `init.ts` import only resolves for packages with no dependencies of their own** (measured 2026-11-12: dep-free `left-pad` loads; `mongodb`, which imports `bson`, fails with `Cannot find package`). From source, any installed package works. A config that fails to load is now a loud `crust: failed to load …` warning — it used to be silent. Install the package next to the `init.ts` (`cd ~/.config/crust && bun add …`); for packages with dependencies, run crust from source or use the variant that bundles what you need (e.g. `@lariocpt/crust-mongo`).

```ts
import chalk from "chalk";
crust.fn("red", (text: string) => chalk.red(text));
// Then in the shell:  echo "warning" | red

crust.fn("wrap", (item, l, r) => `${l}${item}${r}`);
// Then in the shell:  echo hi | wrap [ ]
```

The signature is `(item, ...staticArgs)` — static args come from the shell-line tokens after the function name. Explicit `crust.fn` registrations always beat auto-dispatch.

---

## Examples

### API smoke test against a local server

```bash
read fixtures/*.json | POST :3000/users | expect 201
```

(`read` yields each file's **contents** — a bare `fixtures/*.json` glob would
POST the path strings. For a whole suite of lines like this, put them in a
`.pipes` file and run [test-pipes](#test-pipes).)

### Health-check spam

```bash
range(0, 999) | parallel 50 | GET :3000/health | expect 200 | stats
```

Or in a `.ts` file, run with `bun script.ts`. Plain Bun gives you no crust
globals — those exist only inside a crust line — so the file imports what it
uses itself (`crust/sources` once published; paths below resolve in a checkout):

```ts
import { load } from "../src/sources";
import { parallel, statsStage, timedGet } from "../src/transforms";

const summary = await load([{ durMs: 10_000, rps: 100 }])
  .pipe(parallel(50, timedGet("http://localhost:3000/health")))
  .pipe(statsStage())
  .collect();
```

### Log mining

```bash
# On-disk sweep: read streams file CONTENTS (a bare **/*.log glob yields
# PATHS — grep would match filenames and count 0).
read **/*.log | grep ERROR | wc -l
read **/*.log | grep ERROR | filter (l => !l.includes('healthcheck')) | wc -l

# Live: native grep is line-buffered, so follow streams don't stall.
tail -F app.log | grep ERROR

# Anything that writes to a pipe becomes a source via stdin:
docker logs -f my-app | crust -c 'stdin | (l => JSON.parse(l)) | filter (e => e.level >= 40) | (e => e.msg)'

# Iterating on filters? Hold the stream once, query it repeatedly:
logs docker logs -f my-app        # then: grep ERROR / filter (…) / stats --every 5
```

After a shell stage like `grep`, items are individual lines, which is what
makes the `filter` predicate per-line. See [logs](#logs--interactive-log-searching)
for the interactive session.

### Build artifacts (using a globally-installed bundler via init.ts)

```ts
// in ~/.config/crust/init.ts
import { build } from "esbuild";
crust.fn("bundle", async (entry: string) => {
  await build({ entryPoints: [entry], bundle: true, outfile: "dist/app.js" });
  return "dist/app.js";
});
```

Then directly at the shell line:

```bash
echo src/index.ts | bundle
```

---

## Limits

Honest about what doesn't work yet:

- **Job control without a terminal handoff.** `&`, `jobs`, `fg`, `bg`,
  `wait %N`, `kill %N` and Ctrl-Z work ([Job control](#job-control)), but a
  suspended job keeps no tty of its own, and Ctrl-Z during a **foreground
  inherit-stdio child** does nothing at all — Bun ignores `SIGTSTP` and its
  children inherit that ignore, so neither crust nor the child can be stopped
  that way. Ctrl-C is the escape there (the child dies, the line reports 130).
  No `disown`, no `nohup`, no job patterns (`%?vim`).
- **`FOO=x cmd` is transient, as in sh.** A bare `FOO=x` line now persists as
  session state ([Environment assignments](#environment-assignments)); the
  *prefix* form stays sh's, so the variable lives for that command only — on
  purpose.
- **Shell stages see EOF on stdin when the *program* is piped in** (`cmd |
  crust`): crust reads stdin to EOF before the first line runs, so a shell
  stage's stdin is that exhausted pipe. `crust file.crust` does **not** drain
  stdin — its shell stages inherit the pipe and will drink it, so never pipe
  *data* into a script that also reads stdin. The rule is one stdin per run:
  the program, the `stdin` source, or the shell stages, never two of them.
- **From a sourced shell script, only the exported env comes back.** `source`
  runs a `.sh`/`.bash`/`.zsh` file (or one with a shell `#!` shebang) once in a
  child shell: the exported `KEY=value` diff is applied to the session, the
  script's exit code is the line's, and its side effects are real — but unsets
  don't propagate, and the child's cwd never comes back. An unmarked file
  that looks like multi-line shell, or that doesn't parse as crust, is
  refused, never half-run.
- **`$(…)` is a shell-stage thing — crust stages now say so.** Sh
  substitutes `$(…)` once, at the head of a shell stage, and that stays:
  `echo "$(date)"` prints the date, and a `$` anywhere in a mid-pipeline
  grep demotes it to sh, so `range(1,3) | grep $(echo 1)` still works. A
  *crust* stage carrying a `$(…)` is **refused before anything runs** —
  it used to build data from the literal text: `GET $(echo host)/get`
  died with `getaddrinfo ENOTFOUND $(echo`, a network-shaped answer to a
  parse-level problem. The refusal names the two ways that work: end the
  line with a shell stage, or **capture into a variable first**
  (`date +%s | capture TS`, then `GET :3000/?t=$TS`) — crust stages
  expand `$VAR` from the session env, so the value has to live *in* a
  variable, not in the line.
- **No file redirects on crust stages.** `<` / `>` belong to the shell stage,
  whose text goes to `sh` as-is; anywhere else the line is refused — including
  when the redirect is the very thing that hid the stage from the lexer
  (`range(1,3) > f`). Save with `… | cat > f`, feed in from `lines <path>` /
  `read <path>`. (Not to be confused with the http stage's `--redirect` flag,
  which controls 3xx handling and touches no files.)
- **No syntax highlighting in the editor — a costed decision, not an oversight.**
  Measured 2026-10-29: a full `tokenize` + `classify` pass over a 2000-character
  line costs **0.1 ms**, and ANSI colour bytes do not move the cursor, so neither
  CPU nor the paint is the obstacle. Two things are: the lexer classifies an
  *incomplete* token as a shell stage, so the line you are typing is painted as
  shell until its head token closes — **4–5 colour flips per line** for a
  classify-based highlighter, with `parse()` throwing on 3–11 % of prefixes; and a
  tolerant tokenizer with its own "in progress" state is effectively a second
  grammar to maintain. A third obstacle came down on 2026-10-30: the editor used to
  count characters where a terminal moves columns, and now measures every column in
  **cells** (`src/width.ts`), so it is no longer a reason to leave this unbuilt —
  the tokenizer is. The working route today: put the line in a file and let your
  editor highlight it, and use
  [`--check`](#checking-a-line-without-running-it) on the one you are unsure about.

### Syntax we deliberately did not add

These are not gaps — they are decisions, recorded so they stop reading as
pending work.

- **No `|>` operator.** In crust, `|` *is* the pipe operator. A second spelling
  of an operator that already exists is a second thing to learn, document, and
  disambiguate from the first. In TypeScript host code the answer is `.pipe()`.
- **No `[0..9]` range literal.** It collides twice: `[1,$N]` is a JSON-array
  literal, and `[ … ]` with spaces is the shell's `test` command. A range would
  have to be settled by precedence rules layered over both, and every wrong
  verdict is silent. `range(0, 9)` is inclusive and does the job; `seq` works as
  a shell stage, and `load 10s 100/s` covers rate-shaped work.

```bash
range(0, 9)                       # the inclusive range that [0..9] would have been
range(1,3) | cat > nums.txt       # … and the way to save it
```

See `docs/spec/v0.1-contract.md` for the green-light test contract and `docs/PLAN.md` for the design notes.

---

## Reporting issues

Bugs, unexpected behaviour, or feature requests: open an issue at [github.com/lariocpt/crust/issues](https://github.com/lariocpt/crust/issues).
