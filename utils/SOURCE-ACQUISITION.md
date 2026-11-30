# Bounded WebKit source acquisition

Internal, zero-dependency Linux/Bun tooling using the
[XFS workspace guards](XFS-WORKSPACE.md). This acquires a pinned source snapshot;
it does not build, acquire a complete dependency closure, approve redistribution,
or publish anything.

## Commands

Read-only preflight and plan:

```sh
bun utils/acquire-webkit.ts plan webkit-001
```

Explicitly start a real acquisition:

```sh
bun utils/acquire-webkit.ts acquire webkit-001 --allow-monitored-disk
```

Read-only eligibility inspection for a failed run, followed by an explicit
offline reuse command (the latter performs copying, checkout and verification):

```sh
bun utils/acquire-webkit.ts plan webkit-002 --from webkit-20261130-01
bun utils/acquire-webkit.ts reuse webkit-002 --from webkit-20261130-01 --allow-monitored-disk
```

Reuse requires a fresh destination run ID, matching failed-run evidence,
matching `FETCH_HEAD` and exact depth-one shallow boundary, safe same-device
paths, and an inactive source service. It uses the same workspace-wide lock and
systemd limits as acquisition. It accepts only regular pack/index files and
optional reverse indexes (at most 1,024 files, 4 GiB combined), rejects symlinks,
loose-object layouts, object-info contents including alternates, promisor markers,
incomplete pairs and oversized metadata (64 KiB per evidence file).

Objects are copied through bounded buffers into exclusively created independent
files; there are no hardlinks, alternates or writes to the retained source.
The source Git config, hooks, refs and worktree are not imported or executed.
The new Git environment disables every transport and lazy fetching; reuse makes
no fetch/clone calls and has no network fallback. This is not a network sandbox
against malicious local processes. All Git integrity and streaming tree checks
must pass in the new repository before checkout, followed by normal inventory
and clean-checkout verification.

`reuse.json` and the successful result record the source run, failed-report
SHA-256, copied-file SHA-256 hashes and sizes. Initial failed-source eligibility
is not integrity verification: `plan --from` does not hash or fsck the packs.
Source metadata changes detected during copying fail the run. As with the mount
guards, checks do not remove local path-replacement races or replace a sandbox.
Copying temporarily needs space for both repositories. The 12 GiB monitor counts
the new run; the retained run still occupies disk and affects the free-space
floor. Reuse does not delete, promote, resume in place or approve either run.

The `acquire` command downloads source. It requires the expected XFS filesystem,
at least 30 GiB free, the user systemd manager, Git at `/usr/bin/git`, and cgroup
v2 memory, swap, task and CPU enforcement. No fallback to an uncontained process
is permitted. The internal worker refuses execution outside an acquisition service
with the expected cgroup values.

`--allow-monitored-disk` acknowledges that this XFS mount has no hard directory
quota. Disk checks are best effort, may overshoot, and do not establish a network
transfer-byte cap. Omit the flag and acquisition is rejected before writes.
There is no strict-disk mode pretending monitoring is a quota.

## Identity and isolation

Only `https://github.com/oven-sh/WebKit.git` is acquired. The selected
`autobuild-d6375c72affe0f70222cdcb45012b10f0bf3a9d5` tag must resolve to
`d6375c72affe0f70222cdcb45012b10f0bf3a9d5`.

Git fetch uses depth 1, no automatic tags, no recursive submodules and no partial
clone. There is no broadening retry. System/global Git configuration and inherited
Git environment variables are excluded. HTTPS certificate verification remains
enabled. Hooks and automatic maintenance are disabled; no source recipes are run.
Git uses an isolated HOME and temporary directory on XFS. The Bun supervisor
itself is not a security sandbox against malicious local processes or a privileged
operator changing mounts.

## Limits

| Resource | Policy |
| --- | --- |
| Service lifetime | 30 minutes |
| Service memory | 4 GiB |
| Service swap | Disabled |
| Service tasks/threads | 128 |
| Service CPU | Two CPUs worth of quota |
| Shutdown | Whole service cgroup; forced kill after five seconds |
| Git object storage | Monitored 4 GiB threshold |
| Staging, temporary files and reports | Monitored 12 GiB combined threshold |
| Remaining XFS free space | Monitored 30 GiB floor |
| Diagnostics | 8 MiB |
| Ordinary Git command stdout | 32 MiB |
| Streamed tree-listing metadata per command | 128 MiB |
| Individual tree record (excluding NUL terminator) | 16 KiB |
| Source tree inventory | 600,000 entries |
| Collision-tracking path prefixes | 1,200,000 |
| Collision-tracking prefix strings (original + folded UTF-8) | 256 MiB |

The monitor starts a check roughly every second and does not overlap checks.
Directory measurement takes time; this is not a hard disk bound. Cgroup memory
includes file-cache charges. The limits are initial policies, not measured
requirements for WebKit. Exceeding them fails the run rather than raising limits.

The first acquisition fetched the pinned commit, then failed before checkout:
its tree listing was measured at 65,339,895 bytes and 470,896 entries, exceeding
the old 32 MiB stdout and 200,000-entry policies. The revised tree-only bounds
provide explicit headroom over those measurements. Both pre-checkout validation
and inventory now consume NUL-delimited records incrementally, with backpressure;
neither retains a full listing or entry array. The collision index remains in
memory under the bounds above and the unchanged service memory limit. Prefix
byte accounting bounds encoded strings, not JavaScript allocation overhead.
Malformed UTF-8, truncated records and validation/consumer failures fail the run.
These changes do not prove the actual tree passes all remaining path policies,
fits checkout storage, or completes integrity checks. No acquisition is resumed
or retried automatically.

## Outputs and acceptance

Each new run exclusively creates:

- `staging/<run-id>/checkout/`: source checkout, retained in staging even on success;
- `tmp/<run-id>/`: isolated scratch and Git HOME;
- `runs/<run-id>/started.json`: policy and identity;
- `runs/<run-id>/git.log`: command arguments and bounded diagnostics;
- `runs/<run-id>/inventory.jsonl`: source file SHA-256/size or symlink target;
- `runs/<run-id>/result.json`: success or caught failure.

All paths are below `/mnt/xfs/crust-builds/`. A workspace-wide
`staging/acquisition.lock` directory prevents cooperating acquisitions from
running concurrently. Existing run directories are never reused. Nothing is
automatically deleted or promoted into the configured accepted source location.

Acceptance requires the exact commit, shallow state, Git integrity checks,
no external object alternates/partial clone, supported paths and tree entries,
non-escaping source symlinks, file hashes, a clean checkout and no untracked files.
Gitlinks are rejected as an unresolved source-closure requirement.

An inventory alone is not a success marker: require the final successful
`result.json`, successful service exit, and matching commit. Reports record
observed disk usage, not exact network bytes or measured memory peaks.

## Failure recovery

Once the run-report directory is exclusively created, subsequent caught
initialization failures also receive a failed result, even if staging or temporary
directory creation fails. A preexisting run-report directory is never adopted
or written into.

Symlink acceptance follows intermediate links component-by-component, rejecting
escapes, absolute targets and cycles/excessive expansion (40 links or 4,096
components). Contained dangling targets remain allowed. These checks do not
eliminate the local path-replacement races described above.

Normal caught failures retain a failed report and release the lock. A hard kill,
OOM or disk exhaustion may prevent final reporting and lock removal. A missing
result is incomplete, never success. Consult the named
`crust-acquire-<run-id>.service` and its user journal.

Before manually reclaiming a stale lock, establish that no acquisition service is
running. Preserve failed evidence; retry with a fresh run ID. No automated stale
lock removal, recursive deletion or in-place resume is provided. The explicit
offline reuse command above can copy eligible retained objects into a new run;
failed eligibility or verification never triggers a download.

## Verification

```sh
bun test tests/source-reuse.test.ts tests/source-tree.test.ts tests/source-acquisition.test.ts tests/xfs-workspace.test.ts
```

Tests use tiny local Git repositories plus a generated 470,896-entry stream
larger than 32 MiB; they never fetch WebKit. They do not prove that the actual
pinned tree passes the path policy. Real source acquisition and subsequent
builds remain separate operations.
