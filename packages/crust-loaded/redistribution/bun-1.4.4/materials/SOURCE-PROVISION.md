# Bun 1.4.4 source and relinking provision

Status: **draft arrangement; not an offer of source and not release approval**.

This document records upstream source locations and upstream's relinking
instructions. It does not assert that those references alone satisfy the
obligations applicable to a particular redistributed executable.

## Identified upstream source

Bun:

- Repository: <https://github.com/oven-sh/bun>.
- Release tag: `bun-v1.4.4`.
- Resolved commit: `38afee6c84fcf48c0edb2466aa4b27d287a59c30`.
- Source tree:
  <https://github.com/oven-sh/bun/tree/38afee6c84fcf48c0edb2466aa4b27d287a59c30>.
- Upstream-generated source archive:
  <https://github.com/oven-sh/bun/archive/38afee6c84fcf48c0edb2466aa4b27d287a59c30.tar.gz>.

JavaScriptCore/WebKit:

- Bun's patched repository: <https://github.com/oven-sh/WebKit>.
- Revision specified by the pinned Bun `WEBKIT_VERSION`:
  `d6375c72affe0f70222cdcb45012b10f0bf3a9d5`.
- Source tree:
  <https://github.com/oven-sh/WebKit/tree/d6375c72affe0f70222cdcb45012b10f0bf3a9d5>.
- Upstream-generated source archive:
  <https://github.com/oven-sh/WebKit/archive/d6375c72affe0f70222cdcb45012b10f0bf3a9d5.tar.gz>.

TinyCC:

- Bun's dependency repository: <https://github.com/oven-sh/tinycc>.
- Pinned revision: `05f0fafaa3be31e31d7b4b5c17dc60f62c991171`.
- Source tree:
  <https://github.com/oven-sh/tinycc/tree/05f0fafaa3be31e31d7b4b5c17dc60f62c991171>.
- Upstream-generated source archive:
  <https://github.com/oven-sh/tinycc/archive/05f0fafaa3be31e31d7b4b5c17dc60f62c991171.tar.gz>.
- Bun integration/build definition:
  <https://github.com/oven-sh/bun/blob/38afee6c84fcf48c0edb2466aa4b27d287a59c30/scripts/build/deps/tinycc.ts>.
- Bun patch:
  <https://github.com/oven-sh/bun/blob/38afee6c84fcf48c0edb2466aa4b27d287a59c30/patches/tinycc/tcc.h.patch>.
- Collected [root LGPL text](LICENSES/TinyCC-COPYING.txt) and
  [libtcc.c header](LICENSES/TinyCC-libtcc-NOTICE.txt). The root text is LGPL
  2.1; the header says version 2 or later. These are preserved, not rewritten
  into a new component-wide legal conclusion.

These are upstream references, not Crust-hosted source artifacts. The archives
have not been downloaded, checksum-recorded, or validated as a complete
corresponding-source delivery. A source archive may omit submodule contents,
dependency source, generated inputs, or other material needed for a build.

## Upstream relinking procedure

Bun's pinned [license inventory](LICENSE.md) describes static linking of
JavaScriptCore/WebKit and gives this procedure, to be run in the matching
Bun source tree:

```sh
git clone https://github.com/oven-sh/WebKit vendor/WebKit
bun sync-webkit-source
bun run build:local
```

The sync command uses the revision in `scripts/build/deps/webkit.ts`.
Upstream states that the build compiles JavaScriptCore, Bun's C++ bindings,
and a new Bun executable. This is an upstream procedure, not a procedure
validated by a rebuild during preparation of this collection. Consult the
matching source's build requirements for the target platform.

## Using a modified runtime with the loaded edition

The loaded edition invokes a separate `runtime/bun` executable. A user can
prepare a separate installation directory and place a compatible rebuilt
runtime there. Changes require a new integrity inventory; they must not be
presented as the original release's signed or checksummed contents.

This replaceability description does not establish that the full
source/relink requirements have been satisfied for all statically linked
components. WebKit and other LGPL-covered code require component-specific
review, not just replacing the final Bun executable.

For TinyCC, the collected notices and pinned source/patch references are not
a tested delivery of matching source, build instructions, or any object/relink
materials required for the shipped linkage. Resolve those requirements for
each target; the WebKit procedure above is not evidence that TinyCC's
requirements are satisfied.

## Release-owner work required before publication

For every distributed platform and runtime artifact, record:

- The executable's origin, version, checksum, and matching source provenance.
- The complete applicable source, any local changes, required dependency
  revisions, build scripts and instructions, and any additional object or
  relink materials needed under the applicable licenses.
- The selected source-delivery method and its actual, tested location.
  Preserve the delivered artifacts and their checksums, rather than relying
  on a mutable branch or an unverified source link.
- The party responsible for delivery and retention, and any contact details
  or written-offer terms required by the chosen arrangement. None are
  invented or promised by this document.
- Evidence that a recipient can obtain the materials and use the supplied
  instructions to rebuild/relink for the relevant target.

The actual reviewer must approve the completed arrangement before its
description is entered in `review.json`. Until then, publication remains
blocked. Refer to the accompanying full license texts for their terms.
