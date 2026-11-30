# XFS build workspace

Host-specific, read-only preflight and path configuration for
`/mnt/xfs/crust-builds`. No dependencies, downloads, mounts, directory creation,
global environment changes, or cache migration are performed.

From the repository root:

```sh
bun utils/xfs-workspace.ts check
bun utils/xfs-workspace.ts env run-001
```

Both commands verify the mount before printing JSON and exit nonzero on failure.
`env` adds a validated run identity to the same configuration report. Its
`environment` object is intended to be merged into a future subprocess's
environment, not evaluated as shell code. All configured directories may be
absent; this tool does not claim they have been provisioned.

The expected filesystem is XFS UUID
`39c62da2-7fd6-491f-a88f-ed160ed8d3df`, mounted exactly at `/mnt/xfs`.
It must be writable, permit execution, and have at least 30 GiB available.
Existing workspace path components must be accessible real directories on the
same device, not symlinks. The configuration is deliberately host-specific:
moving to another disk requires an explicit code review, not silent fallback.

## Paths

All paths below are relative to `/mnt/xfs/crust-builds/`.

| Path | Purpose |
| --- | --- |
| `sources/` | Pinned sources; keep Bun's checkout and normal build outputs here |
| `downloads/` | Original acquisition bytes and metadata |
| `cache/bun/` | `BUN_INSTALL_CACHE_DIR` |
| `cache/cargo/` | `CARGO_HOME` |
| `cache/ccache/` | `CCACHE_DIR` |
| `cache/xdg/` | `XDG_CACHE_HOME` |
| `toolchains/rustup/` | `RUSTUP_HOME`; existing home toolchains are not moved |
| `toolchains/llvm/` | Reserved for a future local LLVM installation; no PATH change |
| `tmp/<run-id>/` | `TMPDIR`, `TMP`, `TEMP` |
| `runs/<run-id>/` | Logs and measurements |
| `staging/<run-id>/` | Incomplete acquisitions and kit assembly |
| `artifacts/<run-id>/` | Completed outputs and evidence |

`BUN_WEBKIT_PATH` points to `sources/webkit/` followed by the pinned full commit.
No shared `CARGO_TARGET_DIR` is imposed on Bun's build machinery.

## Operational boundaries

Run preflight immediately before provisioning or starting work. It is a point-in-time
check, not a lock against unmounts, concurrent disk usage or path replacement.
The [WebKit acquisition runner](SOURCE-ACQUISITION.md) rechecks before provisioning
and monitors available space during work. No build runner is integrated.

The current mount has no project quotas. The free-space threshold is not a
hard aggregate storage limit, and passing preflight does not prove that all
future tool writes stay on XFS. Tools may ignore environment variables or use
absolute paths. Verify routing during small trials before large operations.

Creating cache directories, installing toolchains, applying cgroup limits,
fetching source, building, retention and cleanup are separate operations.
Nothing here approves redistribution or changes release publication gates.

## Verification

```sh
bun test tests/xfs-workspace.test.ts
```

Tests cover pure guard failures and configuration without requiring the host's
actual XFS mount. The CLI can separately perform a read-only live preflight.
