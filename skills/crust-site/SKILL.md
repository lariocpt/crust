---
name: crust-site
description: Build a static site with @crust/site under Bun or native/loaded crust with strict project-first selection; compiled core/mongo redirect. Use for fenced html templates, hashed assets, deterministic builds, dev servers and honest diagnostics.
---

# @crust/site — the crust site generator

The generator is the `@crust/site` npm package, executed under Bun >= 1.4.
Windows is supported for this independent package; crust editions stay
Linux/macOS-only.

## Editions and package selection

- Compiled core and compiled Mongo crust retain a redirect: build/dev exit
  1, help exits 0. Compiled core embeds Bun; it is not Node-native and cannot
  reliably resolve arbitrary external npm dependency trees.
- Bun-native (`@lariocpt/crust-bun`) executes `crust site build|dev` with
  user-installed Bun and a compatible project `@crust/site` peer.
- Loaded (`@lariocpt/crust-loaded`) executes the same commands with private
  pinned Bun 1.4.4 and a private site dependency tree.
- Selection follows the canonical config's owning project/workspace,
  including supported hoisted installs, not shell or MCP server cwd.
  Compatible installed project site wins. A declared but missing, broken or
  incompatible package is an error, NEVER bundled fallback. Loaded uses its
  private site ONLY when no project package is selected; native reports the
  missing optional peer.
- Selection requires `@crust/site` ^0.4.2 with `crust.siteAdapter=1`, a
  compatible Bun engine and a working CLI entry. Runtime commands never
  install packages. Pin local site for editor types and reproducible CI.
- Config, layouts and engine must share one canonical package instance.
  `Html` has a private module brand, not `Symbol.for`; do not weaken it or
  mix copies. Import `BuildError` from that same instance for `instanceof`.
  Browser asset bundling resolves project imports separately.
- Loaded's private dependencies are not general user imports. MongoDB itself
  is not included, only its driver. Update the complete verified loaded
  edition to patch its private runtime; updating global Bun does not patch it.
  Choose one global provider of the `crust` command.

Full reference: `packages/site/docs/USAGE.md` in the crust repo (shipped as
`node_modules/@crust/site/docs/USAGE.md`). This skill is the driver's seat;
that file is the contract.

## Workflow

Install dependencies only when authorized. For standalone Bun:

```bash
bun add -d --exact @crust/site@0.4.2
bunx --no-install @crust/site build
bunx --no-install @crust/site build ./site.config.ts
bunx --no-install @crust/site dev
```

With native or loaded crust:

```bash
crust site build ./site.config.ts
crust site dev ./site.config.ts
crust site --help
```

Compiled core/Mongo instead print a redirect and exit 1 on build/dev;
`--help` exits 0. `crust --check 'site build'` validates argument shape,
not installed-package availability or build success. Unknown flags or
subcommands are refused like every builtin.

## Exit codes

- `0` — success, or `--help`. `build` prints exactly one summary line on
  stdout (`crust-site: built N pages, M assets, T ms → <dir>`); diagnostics
  never touch stdout.
- `1` — runtime failure: a failed build prints **every** collected diagnostic
  on stderr (`severity[code]: message` + `--> path:line:col`) and the previous
  output stays untouched (publish is an atomic swap). Dev Ctrl-C exits 130.
- `2` — argument error (unknown subcommand, second positional, flag-shaped
  argument), with the usage.
- Native/loaded report the selected site origin/version on stderr. Package
  selection can fail before engine diagnostics; worker failures remain errors.

## Config shape essentials

`site.config.ts` default-exports a `defineSite()` result. The minimum:

```ts
import { defineSite, html } from "@crust/site";
import type { LayoutContext } from "@crust/site";

export default defineSite({
  site: "https://example.dev", // absolute http(s), path prefix ok, NO trailing slash
  content: {
    directory: "content",
    defaultLayout: "base",
    route: ({ relativePath }) => (relativePath === "index" ? "/" : `/${relativePath}`),
  },
  layouts: {
    base: (ctx: LayoutContext) => html`<!doctype html>
<html lang="en"><head><meta charset="utf-8">${ctx.head()}${ctx.stylesheet("site")}</head>
<body>${ctx.content}</body></html>`,
  },
  assets: { styles: { site: "assets/site.css" } },
  output: { directory: "dist" }, // trailingSlash: "never" is the only accepted value
});
```

Hard rules that bite first:

- **Unknown config keys are errors** at any level — there is no lenient mode.
- Every content page needs a `---` frontmatter block with a **required
  `title`**; unknown frontmatter keys and duplicate keys are errors.
- The layout must hand-write `<meta charset>` and call `ctx.head()` exactly
  once (it emits title/description/canonical/og tags); `ctx.stylesheet(name)`
  / `ctx.script(name)` take **manifest keys** from `assets`, never paths.
- Inline `<script>`/`<style>` bodies are banned; all JS/CSS ships through the
  asset pipeline.

## Common diagnostics and fixes

| Code | Meaning | Fix |
|---|---|---|
| `route.duplicate` | Two files produce the same route; the message names **both** sources. | Rename one file, or disambiguate in `content.route` / a frontmatter `route:`. (Related: `route.case-collision` — routes differing only by case, fatal on case-insensitive filesystems.) |
| `link.broken` | An internal link's destination is not a page of the site. **Error in `build`, warning in `dev`.** | Relative `.md` links resolve against the page's **route**, not its source path — fix the path or add the page. A link to the generated `/404` counts as broken. |
| `frontmatter.missing-title` | A page's frontmatter has no `title`. | Add `title: "…"` to the `---` block. (`description` is optional — absent it is derived from the first paragraph with a `frontmatter.derived-description` warning carrying the derived value.) |
| `asset.unknown-entrypoint` | `ctx.script()`/`ctx.stylesheet()` named a manifest key that was never declared. | Declare the name under `assets.scripts`/`assets.styles` or fix the call — names are map keys, not paths. |
| `build.busy` | Another live build holds the lock for this output directory (e.g. a concurrent `build` while `dev` is running on the same tree). | Let the other build finish; never point two builds at one `output.directory`. |

A failed build rejects with **all** diagnostics at once — fix them in one
pass, don't rerun per error. The full code vocabulary (codes are never
repurposed) is the table in the reference's *Diagnostics* section.

## Verifying a built site with crust

Set `dev: { port: 6100 }` in the config (dev's port is ephemeral when unset),
then crawl the served site with crust's own link checker:

```crust
procs({ site: "bunx --no-install @crust/site dev" })
wait :6100 --timeout 30s
verify-web-links --base-url http://localhost:6100
```

For native/loaded, the process command can be `crust site dev` instead.
Use the absolute active executable path when an MCP host has a different
PATH. In MCP, builds use `crust_run_line` with explicit config/cwd and a
suitable timeout; dev uses existing procs lifecycle tools, readiness,
bounded logs, explicit stop and actual port-release verification. There is
no additional dedicated site tool/schema. Managed workers keep the active
runtime; private dependencies do not become global project dependencies.

The build already validates internal links and fragments against the emitted
HTML; `verify-web-links` adds live status checks and meta/OG diffs on top.
