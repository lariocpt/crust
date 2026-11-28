# Private Bun runtime — 1.4.4

This distribution includes an unmodified Bun executable from Bun 1.4.4.
Bun itself is MIT-licensed. The executable also contains third-party code
under other licenses; crust's root MIT license does not replace those terms.

Authoritative upstream licensing inventory for this exact runtime:
https://github.com/oven-sh/bun/blob/bun-v1.4.4/LICENSE.md

Source and build instructions:
https://github.com/oven-sh/bun/tree/bun-v1.4.4
https://bun.sh/docs/project/building-windows

## JavaScriptCore / WebKit

The upstream notice states that Bun statically links JavaScriptCore and
WebKit under LGPL-2. It describes the opportunity to modify the library and
relink Bun. The patched source is https://github.com/oven-sh/WebKit.

Upstream's relinking instructions, run in the matching Bun source tree:

- `git clone https://github.com/oven-sh/WebKit vendor/WebKit`
- `bun sync-webkit-source` (uses the version pinned in
  `scripts/build/deps/webkit.ts`)
- `bun run build:local`

This rebuilds JavaScriptCore, Bun's C++ bindings and the Bun executable.
A replacement compatible runtime can be placed at `runtime/bun` in a new
installation directory; regenerate the integrity inventory for that modified
distribution, and do not present it as the original signed/checksummed release.

## Redistribution gate

This notice is not a substitute for the full upstream license texts,
source/relink materials or legal review. Before public or LAN publication,
the release operator must provide reviewed redistribution materials containing
the upstream licensing inventory, applicable license texts, and the matching
source/relink provision. Release readiness fails closed without that directory.
The directory is copied into `runtime/licenses/` and covered by versions.json.

## Security maintenance

The private runtime and dependencies are updated by releasing a new loaded
archive, not by updating global Bun. Review upstream advisories and the
dependency inventory for each release. Verify the archive checksum, install
into a new versioned directory and switch only after verification. Never
overlay or silently patch a running immutable release.
