# RelicRat development harness

The harness makes repository rules executable: a known source snapshot, an
isolated PostgreSQL instance, repeatable checks, and evidence of the result.
Symphony schedules work; this harness verifies the resulting application changes.

## Run API checks

On a machine with Docker Engine and Compose v2 or later:

```sh
sh scripts/test-api.sh
```

From this Mac, using the configured SSH alias (Python 3.11+, Git, and SSH):

```sh
python3 scripts/test-api-remote.py relicrat-worker
```

The remote runner transfers current tracked and unignored API source files,
including uncommitted changes, plus the test runner and its Compose file. It
does not copy the Git repository, ignored local configuration, or collection
data. Symlink files are rejected. The snapshot SHA256 identifies the transferred
archive; each run's stdout/stderr and exit status are saved under ignored
`.harness-results/<UTC timestamp>/run.log` locally. No SSH credentials are copied.

The Docker runner builds the existing Python 3.12 API image, starts PostgreSQL
17, applies migrations, runs pytest, then downgrades to base and upgrades again
if tests pass. PostgreSQL data lives in tmpfs. Tests use temporary photo
directories. The stack publishes no host ports and uses an internal Docker
network. Its unique Compose project is removed on success or failure, including
its generated test image. Shared base images and Docker build cache remain.

Use pytest arguments after the host to narrow a reproduction:

```sh
python3 scripts/test-api-remote.py relicrat-worker tests/test_media_api.py::test_refresh_failure_preserves_committed_photo --runxfail
```

The photo refresh regression injects a post-commit read failure and uses a fresh
database session to verify that the committed metadata and exact uploaded bytes
survive. The companion failed-commit test checks that rollback still removes
the file. The pilot removed the strict expected-failure marker after verifying
the fix with `--runxfail`; the regression now runs as a normal passing test.

## Limits

- Only synthetic disposable data belongs here. Migration downgrade destroys it.
- SSH access to the current NAS account includes Docker privileges. This is a
  trusted operator test runner, not a safe sandbox for arbitrary agents.
- Ordinary exits and signals trigger cleanup. A host crash, SIGKILL, or lost
  connection may leave resources behind. Inspect the logged project name and
  remove only that project's resources; never run global Docker prune commands.
- Dependency ranges and base tags are not locked yet. Logs record resolved
  packages, Python version, and build image digest; this is repeatable setup,
  not a guarantee of identical future dependency resolution.
- The API suite validates neither web behavior nor recovery nor all concurrency
  invariants. The original review's other findings remain open.

## Synthetic inventory and photo recovery rehearsal

On the dedicated `relicrat-worker` guest, with the operator-provided disposable
`BUILDX_CONFIG` environment already set:

```sh
mkdir -p .harness-results/recovery
sh scripts/test-backup-restore.sh > .harness-results/recovery/positive.log 2>&1
# Each deliberate damage run MUST exit nonzero; inspect the error and cleanup.
sh scripts/test-backup-restore.sh --missing-media > .harness-results/recovery/missing.log 2>&1
sh scripts/test-backup-restore.sh --corrupt-media > .harness-results/recovery/corrupt.log 2>&1
```

Save each command's exit status immediately. A negative run only demonstrates
media detection if the log reaches damage injection and strict verification
fails for the expected missing download or differing bytes; an earlier build,
restore, or cleanup error is not that evidence. Logs include source revision,
local changes, unique project name, synthetic manifest, and cleanup result.
These logs are ignored local evidence, not retained backup archives. Run the
ordinary `sh scripts/test-api.sh` after the rehearsal as a regression check.
The remote API runner does not transfer or run this recovery harness.

The fixed Compose stack uses the existing API image and PostgreSQL 17 native
`pg_dump` custom format / `pg_restore`, plus Python standard-library tar archives.
No new dependency or production behavior is introduced. A provisional copy, two retained manual reconciliations, referenced synthetic
catalog/release identities, and a generated valid PNG are committed through FastAPI's TestClient with the real
session dependency. The manifest records API responses, UUIDs, ownership,
storage key, all copy/photo/history/catalog row columns, timestamps, schema definitions,
constraints, indexes, triggers, functions, and Alembic revision. The schema
comparison recognizes PostgreSQL 17's two equivalent deparsing forms for the
existing status array casts; changed values/operators remain unequal, with
positive and negative controls run by the driver. Original PNG
bytes are retained separately for exact comparison, not regenerated at restore.

**Consistency assumption:** the seeding API process exits before either backup
starts, and no application server or other writer is running. Both database and
filesystem remain quiescent throughout capture. A database dump alone cannot
make a concurrent filesystem snapshot consistent. Do not adapt this command to
online writes without designing and testing a coordinated consistency boundary.

Before restoring, the source database container (including its tmpfs database)
and source media volume are removed. Restore uses a fresh database and separate
media volume. A fresh API process/session checks the unchanged manifest, current
migration head, row/schema equality, photo ownership and metadata, and exact
API-download bytes and SHA256. Both damage modes run the identical verifier;
missing media must yield a failed download, and corruption must fail byte equality.

Trust boundaries: this accepts no database URL, input archive, Compose project,
media path or restore target. It pins the local guest Docker socket and checks
its engine name; that name is an operational guard, not authentication. Docker
access grants guest control, so only the already isolated dedicated worker is
appropriate. All credentials and records are synthetic. The project has an
unpredictable per-run name, internal networking, no published ports, and only
project-owned disposable volumes. The driver alone is mounted read-only from
the workspace. Only the archive generated by this run is extracted, under the
restored media root with Python's data filter; this is not an importer for
untrusted external backups. No NAS services, real data, or production volumes
are used.

**Destructive disposable cleanup:** ordinary success, failure, HUP, INT and TERM
remove this run's source and restore containers, volumes, generated images,
network, database dump, media archive and fixture manifest. Keep command output
outside these volumes. Cleanup checks for remaining project resources and fails
if any remain; it never globally prunes. SIGKILL, host crash, or Docker failure
can leave resources behind: use the logged project name to inspect and clean
only that run. Disposable deletion is intentional and has no recovery promise.

This is a bounded development rehearsal, not a production backup feature. It
provides no crash-consistent online snapshots, retention, encryption, scheduling,
external backup destination, disaster recovery guarantee, or evidence for a
large collection. Authentication, concurrent writers, hostile archive ingestion,
and recovery across application/schema versions are outside its scope. It does
not complete the first product vertical slice. The reconciliation capability adds migration 0002; see
[the migration and recovery contract](../apps/api/INVENTORY.md). There is no
production backup deployment support.

## Symphony pilot

The root WORKFLOW.md is prepared for Symphony v0.0.3's GitHub Issues adapter.
It requires both `relicrat-pilot` and `agent-ready` labels, limits concurrency to
one agent, and hands off a draft PR without merging or closing the issue.
Removing `agent-ready` makes the issue ineligible for another run.

The prompt's restrictions are workflow policy, not an operating-system security
boundary. Use a dedicated worker VM or equivalent isolated host with its own
Docker engine and synthetic data. Do not mount Technodrome's host Docker socket
or general-purpose SSH credentials into an unattended worker. Bound its CPU,
memory, and runtime operationally; `max_turns` is not a total cost/time limit.

Before launch:

1. Publish/review these harness changes so fresh workspaces can clone them.
2. Provision the dedicated worker with Git, Codex, Python 3.11+, and its own
   Docker/Compose. Install the pinned Symphony v0.0.3 executable for the worker
   platform and verify its published checksum. It embeds Elixir/Erlang.
3. Authenticate Codex interactively on that worker and provide repository-scoped
   Git access. Do not copy the Mac's existing authentication files to the NAS.
4. Configure GITHUB_TOKEN outside the repository with only the repository access
   needed for issues, branches, and draft PRs. Tracker credentials are supplied
   host-side; do not put literal credentials in WORKFLOW.md or logs.
5. Set SYMPHONY_WORKSPACE_ROOT to an absolute directory owned by the worker.
   Run the full harness, `sh scripts/check-worker-sandbox.sh`, and
   `python3 scripts/check-worker-protocol.py` there before
   starting Symphony. Confirm worker sandbox compatibility with its isolated
   Docker engine; don't bypass a rejection. The worker guide describes Ubuntu's
   scoped AppArmor profile required for the sandbox launcher.
6. Use [pilot issue #6](https://github.com/bclark/relicrat/issues/6), also recorded
   in docs/symphony-pilot-issue.md. Create the two dispatch labels if absent and
   apply them only to that one issue when ready.
7. Start Symphony in the foreground with the absolute path to WORKFLOW.md and
   logs outside disposable issue workspaces. Leave its optional HTTP dashboard
   disabled initially. Observe the first run; pause it if handoff or access fails.

See [the dedicated worker guide](worker.md) for provisioning and interactive
login. Codex login and GitHub repository read access are verified. Worker write
permissions and agent sandbox execution remain to be validated. The workflow is not running.
Do not label any issue ready until setup and verification have finished.

## Verification recorded on 2026-10-27

- `python3 scripts/test-api-remote.py technodrome` before adding fault injection:
  23 passed, followed by successful migration downgrade/upgrade.
- The targeted `--runxfail` reproduction on Technodrome: one failure at the missing committed
  photo file, while a fresh database session still found the committed row.
- `python3 scripts/test-api-remote.py technodrome` with fault injection:
  24 passed, one expected failure, zero skipped; migration round trip succeeded.
- `sh -n scripts/test-api.sh`, Python compilation of the remote runner and
  media tests, and `git diff --check`: successful.
- Symphony v0.0.3 Linux x86_64 executable: published SHA256 verified on the NAS;
  `--help` printed usage and exited 1. No authenticated worker run was attempted.

The test suite emits one existing Starlette/httpx deprecation warning. No
application migrations were changed. The photo bug intentionally remains open
for the pilot; the other review findings are also outside this change.

Upstream references:

- [Symphony v0.0.3 implementation and configuration](https://github.com/openai/symphony/blob/v0.0.3/elixir/README.md)
- [Symphony v0.0.3 release and checksums](https://github.com/openai/symphony/releases/tag/v0.0.3)
- [Harness engineering](https://openai.com/index/harness-engineering/)


## GH-13 reconciliation verification (2026-10-28)

Source baseline: `74de7fa4f2789a0539aa681557312695c1f627a6`, with issue workspace
changes published in the GH-13 draft PR. Local full logs are under ignored
`.harness-results/gh-13/`. The dedicated guest engine is `relicrat-worker` and
uses the operator-supplied disposable `BUILDX_CONFIG`.

- Baseline `sh scripts/test-api.sh`: 25 passed; zero skipped/expected failures;
  downgrade to base and upgrade succeeded; project resources removed.
- Final `sh scripts/test-api.sh`: 43 passed, zero skipped/expected failures;
  exit 0, including existing-record migration round trip, deterministic competing
  row-lock requests, and the full downgrade-to-base/upgrade-to-head sequence.
  Six warnings: one existing Starlette/httpx warning and five Alembic configuration
  deprecations exposed by the migration test. Project resources removed.
- `sh scripts/test-backup-restore.sh`: exit 0 after source destruction; both
  events, referenced identities, row/schema equality and exact photo bytes verified.
- `sh scripts/test-backup-restore.sh --missing-media`: expected exit 1 after
  injection, specifically `Photo download failed: HTTP 404`.
- `sh scripts/test-backup-restore.sh --corrupt-media`: expected exit 1 after
  injection, specifically `Downloaded photo bytes differ`.
- All recovery runs reported project cleanup checked, without remaining resources.
  The damage runs are deliberate harness failures, not pytest expected failures.
- `git diff --check` and Python source compilation: exit 0.
- The first extended recovery run correctly reported a schema comparison
  difference caused by PostgreSQL 17's equivalent array cast deparsing for the
  new history status check. An exact normalization rule with changed-value and
  changed-operator negative controls covers that predicate; no schema or media
  equality assertions were removed.

The new tests use real commits and independent sessions for history persistence,
event-write rollback and competing reconciliation requests. The migration test
round-trips 0002 on synthetic pre-existing records in the disposable test database;
the full harness also downgrades through base and upgrades through 0002.

## GH-16 storage verification (2026-10-28)

Source baseline: `448a16e1896a007b6335155b8d9b30c73d455f97` plus this
issue's workspace changes. Migration head is `0003_storage`. Logs are preserved
locally under ignored `.harness-results/gh-16/`; branch/commit identifiers for
published contents are recorded in the draft PR. No dashboard files were changed.
The dedicated guest engine and operator-supplied disposable `BUILDX_CONFIG`
were used; no external data or host services were accessed.

- Baseline `sh scripts/test-api.sh`: exit 0, 43 passed, zero skipped/expected
  failures, six existing deprecation warnings. Head→base→head succeeded through
  0002; project `relicrat-test-1793156881-4` removed its database, image and network.
- Final `sh scripts/test-api.sh`: exit 0, **65 passed**, zero skipped/expected
  failures, 17 warnings (one Starlette/httpx and 16 Alembic configuration
  deprecations). Head→base→head succeeded through 0003; project
  `relicrat-test-1793157121-3` removed its database, image and network.
- `sh scripts/test-backup-restore.sh`: exit 0, project
  `relicrat-recovery-np1udximt9`. After source DB/media destruction, verified all
  row columns/schema, nested locations, current assignment, two movements,
  two reconciliations, referenced identities and exact photo bytes.
- `sh scripts/test-backup-restore.sh --missing-media`: intended exit 1 after
  injection, specifically `Photo download failed: HTTP 404`; project
  `relicrat-recovery-scg3qmz9jn` reported cleanup checked.
- `sh scripts/test-backup-restore.sh --corrupt-media`: intended exit 1 after
  injection, specifically `Downloaded photo bytes differ`; project
  `relicrat-recovery-acgx1jgsfi` reported cleanup checked.
- Positive recovery also reported cleanup checked; no remaining project resources
  were reported. Damage-mode failures are deliberate, not skipped database checks.
- `git diff --check` and Python source compilation with built-in `compile` passed.

Focused checks use real commits/fresh sessions for event persistence and rollback,
exact photo metadata/bytes and retained identification history, overlapping row-lock
requests, and independent concurrent identification/storage revisions. Direct SQL
checks cover revision/event FKs and uniqueness, self/long/multi-row cycles, a
160-level hierarchy, valid multi-row rotation and absent coordination state.
Opposing parent changes on different rows establish both snapshots before the
competing commit and wait for observed PostgreSQL lock overlap. READ COMMITTED
rejects the cycle with 23514; REPEATABLE READ rejects the stale guard write with
40001. Committed graph state remains valid. Migration tests preserve legacy
records, reject a preexisting longer cycle atomically, and round-trip 0003 with
populated movement history on disposable data.

The migration takes an exclusive location-table lock while validating/installing;
hierarchy mutations serialize on a singleton guard write and scan the final graph.
Large-collection load has not been tested. Downgrade destroys movement history and
revisions and removes cycle protection while retaining current assignments; see
[the concrete DB/media backup and recovery procedure](../apps/api/INVENTORY.md).
The recovery rehearsal remains quiescent and same-version only. Authentication,
search, usable frontend/catalog UI, operator production backups, container
reparenting/history and broader provenance remain unfinished. The first vertical
slice is incomplete.

### GH-16 independent review: schema lookup boundary

Two direct-SQL regressions reproduced temporary relation shadowing of the new
hierarchy check and coordination table. Both failed before the correction.
Migration 0003 now pins each hierarchy function to pg_catalog/public with pg_temp
last; the two regressions pass without changing or weakening the cycle checks.
Migrations 0001 and 0002 remain unchanged.

Final operator verification used the storage source plus this correction:

- `sh scripts/test-api.sh tests/test_storage.py::test_hierarchy_guard_uses_canonical_relations`:
  2 passed after the fix (2 failed before it); migration head/base/head passed.
- `sh scripts/test-api.sh`: 67 passed, zero skipped/expected failures, 17
  deprecation warnings; migration round trip through 0003 passed.
- `sh scripts/test-backup-restore.sh`: exit 0 after source destruction; hierarchy,
  guard state, assignments, movement/identification history and exact bytes passed.
- Both recovery damage modes retained their intended exit 1: missing download
  HTTP 404 and differing photo bytes, respectively.
- `git diff --check` passed. Logs are retained in the issue workspace under
  ignored `.harness-results/operator-review/`; only disposable data was used.

## Inventory text search verification (2026-10-28)

Initially built on main `448a16e1896a007b6335155b8d9b30c73d455f97`,
before storage/dashboard PRs merged. The operator ran
`python3 scripts/test-api-remote.py relicrat-worker`, which executes
`sh scripts/test-api.sh` on the isolated guest with disposable PostgreSQL 17.

- Baseline: 43 passed, zero skipped/expected failures, exit 0 and migration round trip.
- Before implementation, `python3 scripts/test-api-remote.py relicrat-worker
  tests/test_inventory_api.py::test_search_each_field_and_trim --maxfail=1`:
  expected exit 1; search returned an unrelated copy because `q` was ignored.
- Before integration with storage, full suite: 62 passed, zero skipped/expected failures, exit 0, including
  literal wildcard/backslash/quote handling, NUL/length validation, catalog-only
  exclusion, multiple-copy pagination, and unchanged history/photo bytes.
  Six existing Starlette/httpx and Alembic configuration deprecation warnings.
- That API snapshot SHA256 is
  `a6a7737e1e7969e15f1f51f410e362b18b80ef0bbd24013c66eae5e1fdc8cf22`.
  Head → base → head migrations succeeded; each run removed its own disposable
  project. Full output and exit statuses are retained in ignored local harness logs.
- `git diff --check` passed. No migration, dependency, deployment, or permission
  changes. Recovery and web checks were not run for this read-only API change;
  large-collection performance is unmeasured. Symphony remained stopped.
  These initial results precede the combined verification below.


### Combined verification after storage/dashboard merge

Integrated merged main `5ee13b8deb872895c3396a6a8b7b0f2d101ca91d`, retaining
storage and dashboard changes and resolving status-document conflicts. No deployed
migration was edited. Extended the unchanged-state search check to first assign
a storage location and then verify the same storage revision and movement event.

`python3 scripts/test-api-remote.py relicrat-worker` passed with **86 passed,
zero skipped/expected failures**, exit 0 and 17 existing deprecation warnings.
Snapshot SHA256:
`1d35384fe8e82e24c3e799866a0ba95c0c5e62e16f1aa7d1b62eddafb8415841`.
The combined suite includes storage hierarchy isolation races, shadowing guards,
reconciliation concurrency, search, and media checks. Migration head 0003 → base
→ head passed; its disposable project/container/network/image were removed.
Recovery and web checks were not rerun; no new search migration or dependency.

## Browser/API connection verification (2026-10-28)

Built on merged search main `de8ff402f846c2d07acfa83417c62e5c7571b350`.
The inventory screen remains a placeholder; this adds its same-origin server
connection and Compose media configuration, without changing API domain code.
See [web setup and trust boundaries](../apps/web/README.md).

- Host `npm test` in apps/web: 10 passed, zero failures/skips/todos; Node 26.12.1.
  `npm run lint`: exit 0. Initial host `NEXT_TELEMETRY_DISABLED=1 npm run build`
  passed; the final production build was also verified in the worker container.
- Worker `sh scripts/test-web.sh`, bounded externally by a 15-minute timeout:
  exit 0. Production Next.js 15.5.28 build passed under Node 22; all 10 boundary
  tests and TypeScript checks passed in that image. PostgreSQL 17 migrated to 0003.
- The built Next route exercised JSON intake, multipart photo upload, nested
  storage creation/assignment/history, stale-revision rejection, literal search,
  rejected cross-site writes/oversized JSON, and exact binary photo download.
  Recreating the API container retained the same copy/state/history/photo bytes.
- The first integration attempt failed a legitimate POST with 403: Next.js
  normalized its internal URL to localhost while the caller used 127.0.0.1.
  The corrected check compares Origin with actual Host and scheme, ignoring
  forwarded host headers. A regression covers the normalized URL and spoofed
  forwarded host. No cross-origin rejection assertions were relaxed.
- Final transferred source archive SHA256:
  `aaa42c8b9cc0b5859ec1c0d4a70ead4e1079249c7c8528a5034e6c9bc8f0dcde`.
  An independent comparison matched all 11 runtime/test/config file hashes to
  the tested guest snapshot. Compose config checks confirmed loopback-only
  development ports, server-only internal API origin and a named media mount;
  the integration stack had no published ports and an internal runtime network.
- Both integration projects removed their containers, volumes, networks and
  generated images, including the failed attempt. A separate resource query
  confirmed zero leftovers. Symphony stayed stopped. Full logs and hashes are
  retained in ignored `.harness-results/browser-api/` operator evidence.
- `sh -n scripts/test-web.sh` and `git diff --check`: exit 0. No API pytest suite,
  migration downgrade or recovery rehearsal was rerun for this web/Compose-only
  change. The integrated stack verifies migration upgrade and media persistence,
  not backup/restore, a browser UI, authentication or production readiness.

The committed npm lockfile records existing web dependencies; Docker uses npm ci.
No new application dependency or database migration was added. Development photo
and database volumes must be preserved together; down --volumes destroys them.
Existing unmanaged media is not automatically moved into the new named volume.

## First inventory screen verification (2026-10-28)

Built on merged browser/API main `299aeaffb9cb6b4a6eb78e9e977314b6d4d09810`.
The owner confirmed add-first and building the working screen directly. This
bounded screen covers provisional copies, photos, explicit storage, and search;
it is not catalog identification UI, authentication, or production recovery.

- Host `npm run lint` and `NEXT_TELEMETRY_DISABLED=1 npm run build`: exit 0.
  An initial CSS alignment warning was corrected before worker verification.
- Dedicated worker `sh scripts/test-web.sh`: exit 0; production Next build,
  TypeScript and **10 Node boundary tests** passed, zero skips/failures. Fresh
  PostgreSQL 17 upgraded through 0003. The HTTP smoke retained copy/history and
  exact photo bytes after API-container recreation; its own resources cleaned.
- `npm run test:browser` with isolated Chrome and an operator-provided loopback
  bridge to a fresh no-port worker stack: **7 passed, zero skipped/failures**.
  Six fixture-driven cases cover intake, duplicate submission, separate failed
  photo saves, uncertain writes, outages, unreadable/network responses, read
  races, storage conflicts, bounded paging, escaped text, keyboard focus and
  narrow-screen overflow. The seventh drove actual Chrome → production Next →
  FastAPI → PostgreSQL/media: copy, photo, nested locations, explicit assignment,
  literal search, page reload, exact photo download and retained movement.
- The real-write test refuses a nonempty inventory. The two stacks used unique
  projects, an internal network and no published ports; synthetic data only.
  The temporary Mac bridge used existing ordinary two-hop SSH sessions into
  the test web container; no NAS forwarding or permissions were changed.
- Scoped source archive SHA256:
  `32eb0c78a34e3775f489f982cd29ef6fd1553e91fbd7da9c42a4f780f8e47613`.
  Thirteen runtime/test/config file hashes independently matched the tested
  guest snapshot. The worker audit verified no published ports, exact synthetic
  fixture state and photo checksum, with Symphony stopped.
- The first browser attempt hit a test-selector ambiguity with Next's route
  announcer; the selector now names the actual form error. An early dev-server
  mobile capture was malformed; final production captures settled focus/scroll
  and were visually opened and verified before independent review.
- The layout detector ran once and returned no findings. Independent finish
  review returned **ship**, with no material UI fixes, scoped to this first
  synthetic workflow. Root design records describe the built app; the historical
  progress-dashboard design record is retained separately, with its HTML unchanged.
- `git diff --check`: exit 0. Playwright is test-only and lockfile-pinned; no
  application dependency, API domain implementation or migration changed.
  API pytest, migration downgrade and recovery rehearsal were not rerun. The
  web harness checks fresh schema upgrade/media persistence, not backup recovery.

After verification the operator stopped both disposable stacks, the temporary
bridge and the local preview; project resources and logs are checked separately.
Synthetic-only hands-on use is appropriate after review and a separately started
private preview. Unsaved drafts remain page-local; catalog identification and
production deployment are still unfinished. Local ignored evidence is retained
under `.harness-results/intake-ui/`, including exact commands, failed/final logs,
source hashes, captures and the independent review verdict.


## Offline operator backup verification

See [the backup/restore runbook](backup-restore.md) for retained synthetic bundles,
app downtime/restart, exact image requirements and fresh offline restore.
`python3 -m unittest discover -s scripts -p test_backup.py -v` exercises local
bundle/archive/capture-lock boundaries. `python3 scripts/test-operator-backup.py`
on the dedicated worker invokes the actual commands using only fresh synthetic
projects, destroys its source before restore, reuses the independent row/schema/API
verifier and rejects damaged dump/missing media/corrupt media/unsafe tar/changed row fingerprints. It removes
only its own projects. This is separate from the existing disposable rehearsal and
never targets the hands-on preview.

Verification recorded on 2026-10-28, based on merged main
`2101a56f850f00d8dc87a4904093153aeb21760d`:

- Local and worker `python3 -m unittest discover -s scripts -p test_backup.py -v`:
  **6 passed**, zero failures/skips. Covers archive/bundle damage and competing
  capture locks, including release after an exception.
- Dedicated worker `python3 scripts/test-operator-backup.py`: **exit 0**. Actual
  commands restarted the app after failed/successful capture, refused overwrite
  and stale Compose configuration before downtime, then restored after deleting
  the source DB/media. The independent fixture verifier compared all seeded
  row/schema values, UUIDs, reconciliation/movement history and exact API PNG
  download. An extra unreferenced hard-linked regular file survived as bytes.
- Five deliberate damage cases each exited **1 at the expected boundary**:
  dump checksum mismatch, missing photo, corrupt photo with updated tar checksum,
  unsafe tar member, and changed expected row fingerprint with updated checksum.
  Restore remained offline/incomplete. Checksum failure created no restore target.
- Cleanup and an independent Docker query found no test/restore containers,
  volumes or networks. The original hands-on preview's three containers remained
  running and its Mac loopback page returned HTTP 200; it was not a capture target.
- `python3 scripts/test-api-remote.py relicrat-worker`: **86 passed**, zero
  skips/expected failures, 17 existing warnings; migration downgrade to base and
  upgrade through 0003 succeeded, exit 0, isolated resources removed.
- Python compilation and `git diff --check`: exit 0. Worker hashes independently
  matched all three final runtime/test files. Local evidence is retained under
  ignored `.harness-results/operator-backup/`.
- An early transfer included macOS metadata sidecars and failed migration loading;
  a clean source transfer corrected it. A later test-only random name included an
  underscore invalid in Docker's generated image reference; hexadecimal project
  IDs fixed it. Final runs passed without reducing recovery assertions.

No web build/browser suite or standalone legacy recovery command was rerun for
this operator-tooling change. The independent legacy fixture verifier was reused
inside the new command integration. No app schema/migration or runtime dependency
changed. These results do not establish production recovery or power-loss safety.

## Manual catalog identification verification (2026-10-28)

Based on merged main `0fd90c424c50ebfe23f29cc3d88d394fa0e368df`.
This extends the existing inventory record with catalog lookup/creation and an
explicit revision-checked reconciliation; no schema migration or dependency.

- `python3 scripts/test-api-remote.py relicrat-worker`: **90 passed**, zero
  skips/expected failures, 17 existing warnings; full downgrade to base and
  upgrade through 0003 succeeded, exit 0. New PostgreSQL checks cover names and
  fields, literal catalog search and page limits, missing/foreign releases,
  similar-name identity separation, no implicit ownership, reconciliation and
  release removal preserving UUID, provisional fields, storage/history and PNG.
- Host `npm test`: **11 passed**, zero skips/failures. Fixed catalog paths retain
  same-origin POST checks, bounded bodies, header isolation and method allowlists.
  An initial sandbox run stalled on its loopback server; it was stopped and rerun
  with the required local-listener permission. `npm run lint` and the initial
  production build passed. Final worker production build/typecheck also passed.
- Dedicated worker `sh scripts/test-web.sh`: exit 0, **11 Node tests passed**,
  fresh migration through 0003, existing HTTP copy/photo/nested storage/search
  smoke and exact photo persistence after API-container recreation; cleanup passed.
- Final `npm run test:browser` with isolated Chrome, the operator's temporary
  SSH loopback bridge, `RELICRAT_REAL_UI_TEST=1` and screenshot output: **10 passed**,
  zero skips/failures. The guarded real test refused nonempty inventory and drove
  production Next/FastAPI/PostgreSQL/media: one copy/photo/nested location,
  category/item/release creation without implicit ownership/linking, explicit
  identification then release removal, preserved copy/storage, two retained
  identification events, canonical-name inventory search and exact photo bytes.
- Fixture browser cases additionally exercise catalog/release paging, independent
  selected-release lookup beyond page one, obsolete search cancellation, clearing
  a release on item changes, stale and uncertain saves requiring Reload copy,
  no automatic POST retry, escaped catalog names, and existing intake/storage
  failure, race, keyboard and mobile behavior. Creation drafts remain page-local.
- Desktop1440/mobile390 production screenshots were opened and validated. A
  bounded inspection batch removed redundant single-page controls, themed native
  radios and corrected footer claims; confirmation captures remained valid. The
  detector ran once and returned no findings. No decorative raster/icon assets.
- Ten final runtime/test file hashes independently matched the worker snapshot.
  Test stacks used an internal network and zero published ports, via ordinary SSH
  sessions without NAS forwarding changes. Symphony stayed stopped. Both test
  projects removed their containers, volumes, networks and images; independent
  queries confirmed cleanup. The separate original trial remained running and
  returned HTTP 200, without upgrading its code or changing its records.
- Python compilation and `git diff --check`: exit 0. Full local evidence is under
  ignored `.harness-results/catalog-identification/`.

Catalog editing/merging/deletion, authenticated actors, automated identification,
production recovery and real collection data remain out of scope. Manual create
keys are UUID-based; matching names do not infer uniqueness. Offset pages can shift
under concurrent creation. No backup/restore suite was rerun for this change;
existing row/history preservation is checked through API/browser integration.
The completed synthetic vertical workflow is not a production-readiness claim.

The fresh independent finish review found the inherited presentation consistent
and requested only a PRODUCT.md capability/evidence correction. The documenter
completed that update and preserved DESIGN.md/design.json byte-for-byte. The
reviewer’s verdict pass scored its sole material fix resolved, disposition ship;
that pass is scoped to the documentation fix. Human PR review/merge is separate.

## Single-owner access verification (2026-10-28)

Based on merged main `1455b4eb04c3684e41209c12ce93f73e697c06fa` (PR #25).
The owner chose an SSH-provisioned password. Migration 0004 adds revocable owner
sessions and a serialized failed-login guard; no collection rows are rewritten
and no runtime dependency is added. The existing trial has not been upgraded.

- `python3 scripts/test-api-remote.py relicrat-worker`: **97 passed**, zero skips
  or expected failures, 20 warnings; full downgrade to base and upgrade through
  0004 succeeded. Auth tests cover anonymous data/upload/docs denial, bounded
  login and sanitized validation, token-hash-only storage, logout replay,
  expiry, password/secret rotation, concurrent failed-login throttling, missing
  configuration and auth migration preservation of an existing copy. Existing
  domain tests sign in through the actual login endpoint.
- `sh scripts/test-web.sh` on the dedicated worker: production build/typecheck,
  **19 Node tests**, zero skips/failures, and fresh migrations passed. HTTP smoke
  verifies authenticated copy/photo/storage/search and exact photo persistence
  after API recreation. Both passes completed; scoped cleanup exited 0.
- Host Node tests, TypeScript check and production Next.js build also passed.
  Boundary checks cover HTTPS and loopback cookie policy, Host/Origin pinning,
  cookie-to-Bearer isolation, token-free browser JSON, login limits/errors,
  session lookup and confirmed server-side logout before cookie deletion.
- `npm run test:browser` with `RELICRAT_REAL_UI_TEST=1`, isolated Chrome and a
  loopback SSH bridge to the disposable no-port worker stack: **11 passed**, zero
  skips/failures. The existing real inventory/catalog workflow still preserves
  physical-copy UUID, photo bytes, storage and reconciliation history. The new
  flow verifies guest redirects, wrong/right password, HttpOnly/Strict cookie,
  no JavaScript token access, no-store pages, cross-origin write rejection,
  anonymous photo denial, reload persistence and logout-cookie replay denial.
- `python3 scripts/test-operator-backup.py`: positive capture/restart, source
  destruction, fresh restore and independent fixture verification passed; five
  damaged-bundle modes were rejected. Stale Compose settings still fail before
  stopping writers. The test now includes auth tables and supplies synthetic
  credentials only to its independent verifier; actual restores remain stopped
  without owner configuration. Cleanup of all owned resources passed.
- `python3 -m unittest discover -s scripts -p 'test_*.py' -v`: **11 passed**.
  Python compilation and `git diff --check` passed. Setup
  checks verify private exclusive output, no secret stdout, password verification,
  unsafe-origin refusal and refusal when hidden password entry is unavailable.
  The bridge checks host/origin/path/length guards and selective cookie forwarding.
- Desktop/mobile inventory and login-error captures were inspected. A mobile
  login capture was replaced from a fresh fixed-size context after a resize
  rendering artifact; no UI change was needed. The detector ran once and returned
  no findings. No decorative asset or design-system change was introduced.

An early web smoke failed because it checked gateway readiness before the
recreated API was ready; the final check waits for API health as well. The first
operator run exposed Compose `--hash` omitting env_file resolution; the tool now
hashes the fully resolved model through stdin, preserving stale-config rejection
without a credential-bearing temporary file. Final integrations passed.

Local logs are under ignored `.harness-results/owner-authentication/` in the
operator's main checkout. This evidence covers synthetic development only.
HTTPS ingress, public deployment, MFA, multi-user permissions, large-load budgets,
off-host backup and production recovery remain unverified/out of scope. Restore
promotion requires a fresh session secret, as documented in owner-access.md.

All 41 changed runtime/test source hashes matched the worker snapshot. Root
development Compose rendered successfully with public synthetic credentials; it
was not launched. The separate disposable browser stack and Mac bridge were
removed after verification. The existing trial on port 56742 still returned 200.

The fresh finish reviewer matched all four captures to the inherited Operate
system and requested only PRODUCT.md truth/persistence corrections. The shipped
documenter updated those claims and preserved DESIGN.md/design.json byte-for-byte.
The reviewer's verdict pass scored that sole documentation fix resolved,
`disposition: ship`; that verdict pass covers the listed fix. Human PR review,
merge, private password setup and trial upgrade remain separate next steps.

## PostCSS dependency security verification (2026-10-28)

Based on merged owner-access main `e86827727d64361b00446b8de105eb3bc51feca6`.
Next 15.5.28 pins PostCSS 8.4.31. A scoped npm override now resolves its copy to
8.5.32 without a framework upgrade, new direct dependency or schema change.
The lockfile retains the other package versions. Source-map parsing remains a
filesystem trust boundary even though this app does not accept uploaded CSS.

- The focused source-map regression was run in the old web image with no network
  and **failed as expected**, demonstrating access to a disposable external map.
  It resolves PostCSS through Next and checks absent `from`, parent traversal,
  symlink escape and retained ordinary local source-map support.
- Patched host `npm test`: **20 passed**, zero skips/failures. `npm run lint` and
  `NEXT_TELEMETRY_DISABLED=1 npm run build` passed. `npm ls postcss` confirms Next's
  actual dependency is 8.5.32. Both `npm audit` and `npm audit --omit=dev` report
  **zero vulnerabilities** against the registry's current advisory data.
- Worker `sh scripts/test-web.sh`: production build/typecheck, **20 Node tests**,
  fresh database migration and authenticated HTTP inventory/photo/storage/search
  smoke passed. Recreating the API preserved exact photo bytes and history.
- Isolated Chrome `RELICRAT_REAL_UI_TEST=1 npm run test:browser`: **11 passed**,
  zero skips/failures, against a separate production web/API/PostgreSQL/media stack.
  This includes existing catalog/intake behavior and real guest/login/reload/
  logout/captured-cookie rejection. No screenshots or design changes were needed.

The initial regression assertion was corrected to accept a fully absent map as a
valid rejection; final assertions still fail on 8.4.31 and pass on 8.5.32.
Logs are retained under the operator's ignored `.harness-results/postcss-security/`.
No full API or backup suite was rerun: this patch changes only a web dependency
and its focused regression. Audit results are dated evidence, not a promise
against undiscovered vulnerabilities. The running trial remains on merged code
until this security patch is human-reviewed and merged.

## First encrypted off-host recovery copy (2026-10-28)

The operator completed the manual procedure in [off-host recovery](off-host-backup.md)
against the merged authenticated synthetic trial at
`e86827727d64361b00446b8de105eb3bc51feca6`. Existing offline capture commands
briefly stopped/restarted only its web/API writers. Exact API/db/web images and
reviewed Git source were included without owner environment credentials.

The complete capsule was streamed over the existing SSH helper into native
OpenSSL CMS authenticated encryption on the Mac. The roughly 455 MiB archive is
outside Git in a private directory; the separate private decryption key never
went to the NAS. An encryption/decryption roundtrip and changed-ciphertext rejection
were checked with disposable bytes. The actual copied archive then authenticated,
and every member hash and all three saved image identities verified. Initial image
verification stopped on an OCI-vs-configuration-hash mismatch; using actual OCI
manifest/index digests resolved the check without changing the exported data.

The backup recovered from that Mac archive was uploaded into a separate private
location and restored to fresh offline volumes. The existing restore verifier
matched all rows, migration state and exact media checksums. The resulting
project was retained stopped, with no API/web started. Temporary decrypted Mac
data was removed. The live trial's login still returned HTTP200. Private logs
and receipts remain under ignored `.harness-results/off-host-backup/`; durable
recovery instructions and a non-secret receipt accompany the encrypted archive.

This is a verified manual off-host copy on a separate computer, not off-site
storage, automated scheduling/retention or a full replacement-host rehearsal.
Saved image identities were validated, but loading into an empty image store was
not tested. Separate protected key custody remains unconfirmed. No application,
schema, dependency, production deployment or public-network change was made for
this operational/docs milestone; no application suites were rerun for these docs.

## Daily backup task and key-custody preparation (2026-10-28)

The operator enabled a daily task in this existing local chat at 03:00 in the
operator's America/New_York timezone. It uses the current deployed-release record
and [the bounded daily contract](scheduled-backups.md), not a working branch or
previous rollout snapshot. The native task returned ACTIVE and its saved daily
hour was checked; it has not yet reached its first scheduled invocation.

Before activation, the complete operation was run manually once against the
current authenticated synthetic trial: genuinely fresh offline capture and app
restart; exact image/source export; authenticated encrypted Mac transfer; copied
artifact decryption and all member/OCI identity hashes; fresh offline restore
matching all rows, migration state and media checksums. The newly owned successful
verification project was stopped and removed, with container/volume/network
cleanup independently checked. Only that run's temporary staging/plaintext was
removed after verification; previous encrypted archives and retained manual
restores were preserved. The live login still returned HTTP200. Both machines
passed the minimum5GiB capacity preflight. Private evidence is under the original
operator checkout's ignored `.harness-results/scheduled-backups/`.

The existing Mac recovery key/certificate were packaged into a private mode0600
local import ZIP; ZIP integrity and expected entries passed. The owner selected
1Password secure-file storage for the second copy and unlocked the native app
directly. A Document named RelicRat backup recovery key was saved in the Personal
vault; upload completion was observed. The downloaded vault ZIP matched the
original byte-for-byte, and its extracted key successfully decrypted a disposable
OpenSSL CMS envelope. The temporary import kit/download/extracted copies were
removed after verification; working Mac key/certificate and the vault Document
were preserved. Independent key custody is verified. No key value was displayed
in chat, Git or NAS logs.

No app/schema/dependency change was made and no app test suites were rerun for
these operational/docs changes. The Mac and desktop app must be available for
local scheduled work; permissions or unavailable infrastructure can still fail a
run. Routine success stays quiet; new/changed failures or required actions are
reported. No automatic archive retention, off-site backup service or replacement-host/
empty-image-store recovery is claimed. The independent key copy is separately
verified as described above.

## Empty-image-store recovery verification (2026-10-28)

The actual encrypted Mac archive for deployed source `ed8d0e3` recovered into
a disposable Docker engine with an independently empty containerd content store.
Authenticated decryption, every capsule member hash and exact archived source
bytes passed before upload. The engine had zero images, containers and volumes,
a different engine ID, private mount/network/PID namespaces and no external
route. An expected restore attempt rejected the absent image before creating
resources. `docker image load --input images.tar.gz` then loaded all three saved
IDs; each matched the authenticated capsule.

The archived `scripts/backup.py` module's existing restore function ran
with only its process-local Docker target pointed at the disposable socket.
Its PostgreSQL restore verifier matched every row, migration head, referenced
photo and complete media checksum inventory in fresh volumes. The saved web
image ran `npm test` with network disabled: **20 passed, 0 failed, 0 skipped**.
No build, pull, owner credential transfer, restored API/web server or promotion
was needed. See [the rehearsal record](empty-engine-recovery.md) for isolation
and three failed environment probes corrected before the passing fresh run.

The successful project's containers/network/volumes, temporary daemons, owned
cgroup, all four attempt directories and earlier test namespace were removed.
Live trial IDs, image IDs, starts, running state and mounts matched before/after.
After cleanup, the loopback login returned HTTP200 and unauthenticated
`/api/v1/inventory` returned HTTP401. The encrypted archive checksum remained
unchanged. Private logs/receipts remain under the original operator checkout's
ignored `.harness-results/empty-engine-rehearsal/`.

This documents operational verification; there is no app, schema, dependency or
deployment change. The full API suite, web build and browser interaction suite
were not rerun. This test reused the installed worker OS/kernel and runtime
binaries, so replacement-host provisioning and off-site recovery remain untested.
Success applies to this archive/release, not every future scheduled backup.

## Immediate storage selection verification (2026-10-29)

Choosing a location now sends one revision-checked move immediately. The selector
shows only the last confirmed assignment while saving; nearby status text reports
“Saving location…” and then “Added to Comic box B.” after confirmation. Selecting
Unassigned removes the assignment with history retained. There is no separate
Save location action. Creating a location still does not move the copy or change its confirmed selection.

Host `npm run lint`, `npm test` and `npm run build` in `apps/web` passed; Node
boundary checks reported **20 passed, 0 failed, 0 skipped**. Worker
`sh scripts/test-web.sh` passed a fresh disposable production build/typecheck,
Node tests, migrations and authenticated HTTP/photo-persistence smoke checks.

`RELICRAT_REAL_UI_TEST=1 npm run test:browser` against a separate fresh production
stack passed **14 scenarios, 0 failed, 0 skipped**. The host selected its already
installed Chromium through `PLAYWRIGHT_CHROMIUM_EXECUTABLE`; the first launch
without that override failed because the expected browser binary was absent,
before any scenario ran. Screenshots were enabled through `RELICRAT_SCREENSHOTS`.
The focused regressions exercise immediate single-flight saving, unchanged
selection/no extra write on reload, rejection rollback, uncertain committed
writes requiring review, stale revisions, history-refresh failure after confirmed
success, explicit location creation, unassignment, and preserved copy/photo/history.

Desktop/mobile captures were inspected together; the confirmation sits beside
the selector, mobile has no horizontal overflow, and the existing layout remains.
One scoped Impeccable detector pass returned no findings. Private logs and
captures are under the operator checkout's ignored
`.harness-results/storage-selection-save/`. Disposable test resources were cleaned
up separately from the owner's trial. The live preview/deployment was not changed.

This is a web-only interaction change with no migration or dependency change.
The full API suite and backup/recovery rehearsal were not rerun; existing API
revision/history semantics are unchanged. Native select changes, including
keyboard changes, save immediately as described by the control's helper text.

## Three-copy collection trial regression (2026-10-29)

The real-browser scenario now creates three physical copies through the UI:
 two share one edition, and the third uses another edition of the same catalog
item. After reload, it verifies exactly three stable copy IDs, unchanged creation
times, separate photo IDs and exact bytes, independent storage, retained movement
and identification history, and rejection of a photo requested through the wrong
copy. Catalog/release creation must not add ownership. The scenario refuses a
nonempty inventory and runs only in the explicitly enabled disposable stack.

- `python3 -m unittest discover -s scripts -p 'test_*.py' -v`:
  **14 passed**, including three focused SSH relay checks.
- Worker `sh scripts/test-web.sh`: production build/typecheck, **20 Node tests**,
  fresh migrations, authenticated HTTP smoke and photo persistence after API
  recreation passed; exact disposable cleanup verified.
- `RELICRAT_REAL_UI_TEST=1 npm run test:browser`: **14 passed, 0 failed,
  0 skipped** against a separate empty stack on Mac loopback port 63112. The host
  selected its installed Chromium using `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.
- The revised SSH helper also passed a deliberately recreated conflicting Docker
  subnet while the live login returned 200 and unauthenticated inventory 401.
  Interactive worker access passed. See [the worker route regression](worker.md).

The first attempt was interrupted by that routing collision before browser
validation. The final run used the fixed helper. Both the failed run's exact
resources and the successful run's containers, volumes, networks, generated
images, staging and temporary bridge were removed; retained restores and the
owner's trial were preserved. Private evidence is under the operator checkout's
ignored `.harness-results/collection-trial-regression/` and
`.harness-results/worker-recovery-20261029/`.

There is no app, schema or credential change. The full API pytest suite,
backup/recovery rehearsal and a fresh VM-container build were not rerun for this
harness/transport change. The existing VM container already supplies Python;
the Dockerfile now makes that requirement explicit for future builds.

## Collectible detail clarity (2026-10-29)

The owner completed the Copper cover exercise but found catalog/release/linking
language and separate create/save controls confusing. The record now asks “What
is this?”, uses collectible and edition/variant terminology, places edition
creation beside its selector, and presents one primary Save details action.
Saved details and pending choices are separate. Successful edition creation closes
its empty form and retains keyboard focus on the disclosure; assignment still
requires the existing explicit revision-checked save. Unknown editions, retained
history, stale revisions and uncertain-write locks keep their existing behavior.

- Host `npm run lint --prefix apps/web`, `npm test --prefix apps/web` (**20 passed**),
  browser-test syntax and `git diff --check` passed.
- Worker `sh scripts/test-web.sh` passed production build/typecheck, **20 Node
  tests**, fresh migrations and authenticated HTTP/photo-persistence smoke after
  API recreation. A final web rebuild/typecheck included the visual fix batch.
- Final `RELICRAT_REAL_UI_TEST=1 npm run test:browser` with installed Chromium:
  **16 passed, 0 failed, 0 skipped**, on a separate fresh disposable stack.
  Checks include Enter creating only the edition, pending/saved distinction,
  explicit assignment, collapsed-form keyboard focus, long untrusted names at
  1440/768/390px and doubled root text size, and existing three-copy/auth/conflict
  regressions. Relevant runtime and browser-test source hashes matched the worker.
- Initial desktop/phone captures were inspected together. One fix batch collapsed
  successful edition creation and wrapped long pending names. The focused long-name
  check failed on the previous build's desktop overflow and passed in the final
  full suite. Its first concurrent probe timed out before the UI assertion; the
  meaningful reproduction was serial. Final desktop/phone captures confirmed the
  fix. One manual design detector pass returned no findings; the incumbent visual
  system and sidecar were preserved.

Both the successful test project and its preliminary web integration project
were scoped for cleanup; the temporary bridge and uploaded staging were removed.
Private evidence remains under the operator checkout's ignored
`.harness-results/clear-collectible-details/`. The live trial's original container
IDs remained running, with no published ports. This UI-only change has no API,
schema, dependency or credential change. Full API pytest and backup/restore were
not rerun. Human review/merge and a later trial upgrade remain separate steps.

## Copy-first title and edition editing (2026-10-29)

After the clarified catalog flow still confused the owner, saved copies now begin
with their existing title and an optional edition field in one Edit this copy
form. Ordinary edits do not read catalog lists, create shared records, match
identities or add ownership. The former matching workflow remains available
under a closed Advanced disclosure. Saved-copy status replaces unmatched-as-
unfinished wording in the everyday flow. Personal labels and catalog identities
remain distinct; see ADR 0003 and the inventory contract.

- `python3 scripts/test-api-remote.py relicrat-worker`: **113 passed**, zero
  skips/expected failures, **25 deprecation warnings** (Starlette/httpx and Alembic
  path splitting), followed by successful full downgrade to base and upgrade
  through 0005. Covers atomic/no-op/stale/concurrent edits, meaningful copies,
  metadata/media preservation, literal label search, rollback and migration
  defaults/round trips. A subsequent focused run of the direct database-constraint
  case passed, including duplicate audit-revision rejection.
- Host `npm run lint --prefix apps/web`, `npm test --prefix apps/web` (**21 passed**),
  Python compilation, browser-test syntax and `git diff --check` passed.
- Worker `sh scripts/test-web.sh`: production build/typecheck, **21 Node tests**,
  fresh migrations, authenticated HTTP/photo-persistence smoke and scoped cleanup
  passed. A separate fresh production stack hosted browser verification.
- `RELICRAT_REAL_UI_TEST=1 npm run test:browser`: **21 passed, 0 failed, 0 skipped**.
  Includes real copy-title/edition persistence through subsequent reconciliation,
  exactly three physical copies, unchanged media/storage/history, no automatic
  shared-record creation, explicit advanced matching and existing owner boundaries.
  The new copy-first cases cover prefilled title, one save, edit history/reload,
  validation, stale revisions, uncertain commits and unchanged inherited editions.
  Two subsequently added edition-read checks were run with `--test-name-pattern`:
  **2 passed**, no failures/skips, covering unavailable reads and cancellation when
  changing copies. The production runtime was unchanged between these runs.
- `python3 scripts/test-operator-backup.py` on the disposable worker snapshot:
  actual capture/restart, source destruction, fresh offline restore and independent
  schema/row/media comparison passed with a real edited title, edition and audit
  event. All five damaged-bundle modes were rejected as expected; exact operator
  test resources were cleaned up. No restored API/web server was promoted.
- Desktop1440/phone390 captures were inspected together. The primary form precedes
  photos/storage; advanced matching is closed. No visual fix batch was needed.
  One mechanical design scan returned no findings. The existing design record,
  sidecar, palette and native control patterns were preserved.

Private evidence is under the original operator checkout's ignored
`.harness-results/copy-first-details/`. Browser/API/recovery work used synthetic
resources only. The owner trial was not migrated or changed. Migration 0005 is
additive, but its downgrade intentionally drops personal edition labels and edit
history; capture and verify recovery before rollout, and never automatically
use a destructive schema downgrade as a UI rollback. Empty-image-store/off-site
recovery were not repeated for this feature. Human review, merge and a deliberate
API/schema/web upgrade remain required before this is on the live trial.

### Title-only browser intake (2026-10-29)

The browser now requires a nonblank title for new finds, using native required-field
validation plus a trimmed-content check. Notes, edition, photos, storage and catalog
matching remain optional. API notes-only intake and existing records are unchanged;
there is no migration or dependency change.

- `npm run lint --prefix apps/web`: passed.
- `npm test --prefix apps/web`: 21 passed, no failures/skips.
- Worker `sh scripts/test-web.sh`: production build/typecheck, 21 Node checks,
  fresh migrations and authenticated HTTP/photo-persistence smoke passed; scoped
  cleanup passed.
- `RELICRAT_REAL_UI_TEST=1 npm run test:browser`: 23 passed, no failures/skips.
  The intake regression rejects empty/whitespace titles even with notes, saves
  exactly one copy from a title alone with other fields unset, then adds photos,
  storage and search. Optional notes and uncertain-save review remain covered.
- Desktop and phone intake captures were inspected together; no layout changes
  or visual fixes were needed. `node --check apps/web/tests/inventory.browser.mjs`
  and `git diff --check` passed.

Private evidence is in the operator checkout's ignored
`.harness-results/title-only-intake/`. All browser/integration data was disposable
and synthetic. The full PostgreSQL API suite and backup recovery were not repeated
for this browser-only change. Human review and merge precede preview deployment.

### Records setup and personal observations (2026-10-30)

The first specialized collection setup is Records; Other keeps generic entry.
Setup is optional, server-persisted, revision-checked and previews without creating
ownership. Personal artist/format/type edits retain physical identity and history.
Preferences never remove saved values or infer shared catalog matches.

Validation used disposable synthetic data only:

- `python3 scripts/test-api-remote.py relicrat-worker`: **133 passed**, no skips,
  30 existing Starlette/httpx and Alembic configuration deprecation warnings.
  Includes preference/copy concurrency, failed transaction rollback, validation,
  direct database constraints, legacy-client preservation, literal artist search,
  populated upgrade/downgrade tests and the full migration cycle.
- `npm run lint --prefix apps/web`, `npm test --prefix apps/web`: passed;
  **22 Node boundary checks**, including protected setup routes/origins.
- Worker `sh scripts/test-web.sh`: production build/typecheck, 22 Node checks,
  fresh migrations, authenticated HTTP/photo-persistence smoke and scoped cleanup
  passed. Final API/web images were subsequently rebuilt on fresh owned test data.
- `RELICRAT_REAL_UI_TEST=1 npm run test:browser`: **30 passed**, no failures/skips.
  Covers skip/cancel/back, preview without writes, adjustable fields, title-only
  records, explicit draft discard, hidden populated fields, stale/uncertain setup
  saves, generic fallback, cross-reload preferences and real artist search, plus
  all existing owner/photo/storage/catalog scenarios. Running source fingerprints
  matched the final review source.
- `python3 scripts/test-operator-backup.py`: actual capture/restart, source
  destruction and fresh offline restore preserved configured preferences, real
  artist/format/type values and before/after audit events along with all rows,
  schema and exact media. All five damaged-bundle controls were rejected as
  expected. Operator resources were cleaned; no restored API/web was promoted.
- Desktop and phone setup/preview/entry captures were inspected in bounded passes;
  native controls and the incumbent design were retained. Python compilation,
  browser syntax and `git diff --check` passed.

Initial verification exposed a test SQL binding mistake, PostgreSQL's equivalent
constraint text changing during dump/restore, and two browser timing/label
assumptions. These were corrected; constraints now use explicit text casts,
without weakening exact recovery comparisons. The final API, recovery and full
browser runs above passed. Earlier failed logs remain private for diagnosis.

Evidence is under the operator checkout's ignored `.harness-results/records-setup/`.
Migration0006 upgrade preserves legacy rows/events; its downgrade loses preferences,
record observations and record-only edit events. Never use that downgrade as an
automatic live rollback. A verified fresh recovery capture, review/merge and
API/schema/web rollout are required. The existing owner trial was not modified;
empty-image-store and off-site recovery were not repeated for this feature.

## Visual theme authoring and appearance (2026-10-31)

This change adds an owner appearance editor and an AI authoring contract. Users
choose/edit colors, body/heading fonts, spacing, corners and density; preview stays
in a labeled sample until explicit apply. The API rejects unsupported values,
unknown keys, CSS/URLs and insufficient palette contrast. Applying locks a separate
singleton row and checks an independent revision; previews never write inventory
or preferences. The AI workflow generates a prompt or downloadable Markdown
file, then validates imported JSON. No AI provider or external request is added.

Migration `0008_appearance` adds only appearance settings. Database checks bound
the document and enforce required keys, color syntax and supported options. The
API additionally enforces text contrast on preview/read/apply. There are no theme
timestamps or history. Downgrade locks and refuses a customized theme; export and
explicitly restore default before a reviewed rollback. The earlier Comics
migration test now upgrades specifically to the migration it exercises instead
of assuming it is forever the latest schema. Existing inventory and collection
preferences remain independent. See [ADR 0007](decisions/0007-appearance.md).

Validation executed against synthetic disposable data:

- `python3 scripts/test-api-remote.py relicrat-worker`: **201 passed**, zero skips
  or expected failures, 44 warnings; full downgrade to base and upgrade through
  `0008_appearance` passed and resources were removed. This includes parser,
  contrast, direct SQL constraints, rollback, concurrent saves, authentication,
  preview isolation, no-op/stale saves and guarded downgrade tests. Evidence:
  `.harness-results/20261031T151857.257652Z/run.log`.
- In `apps/web`, `npm test`: **26 passed**, zero skips/failures; `npm run lint`
  and `npm run build` passed. The disposable worker web image also passed its
  production build/typecheck. Local build warned about the pre-existing root
  lockfile; it was left untouched.
- With the disposable worker stack bridged on loopback `63122`, the focused
  browser command `PLAYWRIGHT_CHROMIUM_EXECUTABLE=<existing chromium headless shell>
  RELICRAT_TEST_WEB_URL=http://127.0.0.1:63122 RELICRAT_REAL_UI_TEST=1
  node --test --test-name-pattern='appearance|real theme'
  tests/inventory.browser.mjs` passed **3 scenarios**, zero skips/failures.
  It checks isolated drafts, manual choices, rejected imports, Markdown download,
  no inventory writes, unconfirmed-save reload, real persistence and stale saves.
- `impeccable detect --json apps/web/app/appearance.tsx
  apps/web/app/inventory-client.tsx apps/web/app/globals.css` returned `[]`.
  This mechanical result is not a whole-interface accessibility certification.

The first API run had 200 passes and one failure: the older Comics migration test
hard-coded `0007_comics` as the current head after a failed downgrade. The test
was pinned to its intended revision before the final passing run. Sandboxed local
Node servers could not complete; they were interrupted and the same Node checks
passed with loopback access. Playwright's default browser was absent; the focused
checks used the existing Chromium executable through the runner's supported
`PLAYWRIGHT_CHROMIUM_EXECUTABLE` setting.

The guide is [packages/themes/AUTHORING-PROMPT.md](../packages/themes/AUTHORING-PROMPT.md).
One active owner theme is supported; there is no integrated model, downloaded
font, custom layout/navigation, theme history, or production rollout. Login keeps
the default appearance, and a default-to-saved-theme flash can occur after page
load. Existing full database backup logic includes all public tables; backup and
restore were not rerun for this increment. No real data or live trial was used.

The complete browser regression then passed **40 scenarios**, zero skips/failures,
including real authentication, photos/storage, Records, Comics and theme persistence.
It used the disposable no-port worker stack and the repository loopback bridge:

```sh
cd apps/web
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/Users/bryanclark/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell \
RELICRAT_TEST_WEB_URL=http://127.0.0.1:63122 \
RELICRAT_REAL_UI_TEST=1 \
RELICRAT_APPEARANCE_SCREENSHOTS=/Users/bryanclark/Developer/relicrat/.harness-results/appearance/review \
npm run test:browser
```

The final local correction makes section spacing affect the isolated sample's
padding and action separation. The worker production image was rebuilt, then the
same browser command with `node --test --test-name-pattern='appearance|real theme'
tests/inventory.browser.mjs` replacing `npm run test:browser` reruns the affected
scenarios, including a computed preview-spacing assertion and final captures.
Evidence for the full regression is
`.harness-results/appearance/relicrat-appearance-browser-final.log`; the production
build is `relicrat-appearance-build-final.log` in that same directory.

The final affected browser rerun passed **3 scenarios**, zero skips/failures.
`relicrat-appearance-browser-spacing.log` records that result. Final valid captures
are `.harness-results/appearance/review/appearance-desktop.png` (1440 px wide) and
`appearance-mobile.png` (390 px wide), opened and checked together after the last
correction. They show the isolated Archive sample alongside the unchanged app and
synthetic inventory. A fresh independent Impeccable finish review returned
**ship**, with no material fixes, for this appearance extension and both captures.
No design-system replacement or production-readiness claim is implied.

The disposable worker project `relicrat-appearance-sm5ib6uypd` was removed after
verification. Containers, volumes, networks and project-tagged images were checked
absent; temporary source files were removed and the loopback bridge stopped.
Cleanup evidence is `.harness-results/appearance/relicrat-appearance-cleanup.log`.
`git diff --check` passed. No trial deployment or backup/restore run occurred.

## CSV importer verification (2026-10-31)

The importer uses generated synthetic CLZ/Discogs fixtures. No owner exports are
committed, uploaded to tests or imported into the trial. The full API suite passed
215 tests before adding one additional direct-constraint test; the final focused
import suite exercises parsing, preview read-only behavior, status/quantity
rejection, rollback, retained evidence, exact-file replay, concurrent retries,
provenance constraints and guarded downgrade. The existing API runner also checks
empty-schema migration downgrade/upgrade. Node proxy/security checks passed 27
tests; web TypeScript, production build and HTTP/photo-persistence smoke passed.

Run the dedicated importer browser scenarios separately against an explicitly
owned disposable stack:

```sh
RELICRAT_TEST_WEB_URL=http://127.0.0.1:<disposable-test-port> \
PLAYWRIGHT_CHROMIUM_EXECUTABLE=<installed-chromium-path> \
node --test apps/web/tests/import.browser.mjs
```

Both importer scenarios passed with no skips: UI preview/confirmation/import of a
large synthetic collection, exact-file replay prevention, original-field history,
paging, scoped search, phone layout, invalid rows and uncertain-write recovery.
Screenshots were inspected for fit and readability. The normal inventory browser
suite ran with the large collection retained: 44 scenarios passed; its explicitly
empty-inventory scenario correctly refused to run. That scenario passed on a
separate fresh stack. Its first isolated attempt timed out while loading details;
API logs confirmed the synthetic save, and a fresh isolated rerun passed with no
application or guard changes. Keep this transport limitation distinct from an
application failure; do not weaken the empty-inventory safety check.

A separate named-volume synthetic capture/restore verified batch provenance,
original unknown/source fields, quantity-expanded physical-copy UUIDs, every row,
schema and media fingerprints. Restore API/web were never started. Exact owned
capture/restore resources were removed after success. This is development
verification; it is not permission to import real collections into the trial or
a production-readiness claim. Migration 0009 still needs the explicit release
backup/rehearsal plan before deployment. Source evidence survives normal full
backups; downgrade refuses retained import batches.

Final focused PostgreSQL import run: **14 passed**, two dependency/configuration
deprecation warnings, no skips. Direct SQL attempts to violate source, digest,
parser-version, counts, evidence-object and row/copy bounds were rejected;
restrictive references prevented deleting retained copies or batches.

## Grouped collection verification (2026-10-31)

The shared inventory filter/group read change passed the full PostgreSQL API suite
(**219 passed**, 46 dependency/configuration deprecation warnings, no skips).
After grouping metadata moved into the bounded type configs, the affected
inventory/group/config suite passed **60 tests**, one deprecation warning, no
skips. These cover full-result counts before pagination, exact member scope,
literal wildcard/markup keys, missing artists/series, stable ordering, separate
case values, exact storage/unassigned filters, deleted records and owner access.
No schema migration or data write was introduced.

`npm run lint --prefix apps/web` passed. Node proxy/security checks passed **28 tests**. The worker web harness passed production build, static/Node and
HTTP/photo-persistence smoke checks; final source was rebuilt after the UI fixes.
The existing inventory browser suite explicitly selects Individual copies for its
original workflows and passed **45 scenarios**, no skips/failures, on fresh
synthetic data. Both existing CSV browser scenarios then passed on the updated
browse screen. Three grouped-browser scenarios passed with the resulting large
synthetic collection retained and extended, covering independent group/member
pages, counts, search, unknown artists, draft retention, exact storage, obsolete
reads and a failed location page beyond the first 100.

A final presentation correction indents group members with the existing theme's
rule color and uses count-neutral summary wording. After the final rebuild,
**all three grouped scenarios passed again**, no skips/failures, with generated
large-volume intake. Phone overflow was checked in the browser and the final
mobile capture was inspected. Earlier desktop/mobile captures were also reviewed.

Run the focused grouped suite only on an explicitly owned disposable stack:

```sh
RELICRAT_TEST_WEB_URL=http://127.0.0.1:<disposable-test-port> \
PLAYWRIGHT_CHROMIUM_EXECUTABLE=<installed-chromium-path> \
node --test apps/web/tests/groups.browser.mjs
```

The suite generates its own source CSVs; never use owner exports or the trial URL.
No trial or collection data was used. Backup/restore was not rerun for this
read-only/no-migration increment. Runtime API/web file hashes are checked against
the reviewed source and only the owned test stack, bridge and staging are removed
after success. Build cache and previous retained recovery resources are outside
cleanup scope. Deployment remains a separate reviewed release step.

## Approved brand-derived factory theme (2026-10-31)

The owner accepted the reviewed ivory/white, charcoal and burgundy factory palette,
with sans body/headings, balanced spacing, soft corners and comfortable density.
`packages/themes/relicrat-default.json`, runtime `DEFAULT_THEME`, and all eight
initial CSS roles match. Login uses those same light tokens. The dark preset uses
forest surfaces and contrasting light-gold actions; existing saved dark values are
not silently replaced. No logos, mascot assets, layouts, navigation or theme-schema
fields were added. See the [shared decision record](design/README.md) and
[appearance ADR](decisions/0007-appearance.md).

Migration `0010_brand_default` changes the column default and adopts the new palette
only for exact legacy factory values at revision zero. Changed rows increment
revision so open clients must review stale saves. Previously saved factory choices
and custom values are preserved. Downgrade maps exact new defaults back to old
values with another revision increment, including an explicitly selected new
factory palette; other custom values survive. A re-upgrade retains the nonzero
revision and old palette until an explicit default restore/apply. Historical
migration 0008 is unchanged.

Executed validation, synthetic disposable data only:

- `python3 scripts/test-api-remote.py relicrat-worker`: **206 passed**, zero skips
  or expected failures, 68 warnings. Full downgrade to base and upgrade through
  0009 passed. Five new PostgreSQL cases cover fresh installation, column defaults,
  pristine old values, saved old values, custom values, monotonic revisions and
  downgrade/re-upgrade preservation. Evidence:
  `.harness-results/20261031T181139.144682Z/run.log`.
- In `apps/web`, `npm test`: **26 passed**, zero skips/failures. `npm run build`
  passed compilation and typechecking locally and in the disposable worker image.
  The local build's pre-existing root-lockfile warning is unrelated and unchanged.
- A standard-library AST/JSON/CSS comparison confirmed that the approved portable
  export, runtime theme and eight browser color roles agree. Existing preset tests
  validate all required text contrast pairs through the API parser. The proposed
  light/default text pairs have a minimum 6.21:1; the dark palette minimum is 6.92:1.
- `impeccable detect --json apps/web/app/globals.css` returned `[]`.
- The four affected browser scenarios passed with zero skips/failures using:

```sh
cd apps/web
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/Users/bryanclark/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell \
RELICRAT_TEST_WEB_URL=http://127.0.0.1:63123 \
RELICRAT_REAL_UI_TEST=1 \
RELICRAT_DEFAULT_SCREENSHOTS=/Users/bryanclark/Developer/relicrat/.harness-results/brand-default/review \
node --test --test-name-pattern='appearance|real theme|approved factory' tests/inventory.browser.mjs
```

The browser checks cover login/initial fallback, real light/dark appearance,
manual controls and isolated preview, unsafe import rejection, Markdown download,
unconfirmed-save reload, actual persistence and stale-save rejection. Full
inventory/browser coverage from the preceding theme increment remains historical;
this palette update did not rerun all 40 scenarios. Final screenshots are
`default-desktop.png`, `default-mobile.png`, `dark-desktop.png`, `dark-mobile.png`,
`login-desktop.png` and `login-mobile.png` under
`.harness-results/brand-default/review/`. All six were opened and inspected together.
There is no whole-interface accessibility certification. Backup/restore and live
rollout were not run.

A fresh independent Impeccable finish reviewer returned **ship** for this
palette-only update, with no material fixes, after examining all six final
captures and the synchronized token documentation. An additional enabled/focused
keyboard-pressed check confirmed `active=true`, burgundy
`rgb(130, 59, 61)` background and white text on the primary action; no further UI
correction was required. `git diff --check` passed.

Disposable project `relicrat-brand-default-ogrhuwjm2m` was removed; its containers,
volumes, network and tagged images were checked absent, temporary sources deleted,
and the loopback bridge stopped. Evidence is
`.harness-results/brand-default/relicrat-brand-default-owned-cleanup.log`. The first
reused temporary cleanup helper exited before touching resources because it
expected a different run's manifest; cleanup then used the exact project/path
manifest created for this task. No global cleanup or live services were used.

## Reviewed CLZ storage mapping (2026-10-31)

Import history now offers a CLZ-only source-label → destination → paginated
preview → explicit confirmation flow. Previewing does not write. Creating a
physical location is separate and does not place copies. Each confirmed move
reuses ordinary manual storage history in a single transaction; no schema or
migration changes. Never-placed active owned copies alone are eligible. Already
placed copies, previous manual unassignments and inactive copies are preserved.
The complete label cohort and destination are bound to the review token; a
changed copy revision/status or destination invalidates the whole confirmation.
Concurrent confirmations and races with manual placement serialize on copy locks.
Failed/unconfirmed confirmations discard the UI confirmation and require a fresh
preview; uncertain location creation requires reload/inspection before another
creation. Saves are not automatically retried. Original import rows remain intact.

Limits: one label in one CLZ batch per confirmation; common surrounding whitespace
is normalized, case/internal text remain significant; empty labels excluded and
labels longer than 500 characters explicitly unsupported. Discogs folders remain
source information. No automatic import-time placement, bulk reassignment or bulk
undo. The existing individual location control remains available for corrections.

Validation used generated fixtures and disposable worker projects only:

- `python3 scripts/test-api-remote.py relicrat-worker`: **234 passed**, zero skips
  or expected failures, 70 existing Alembic configuration deprecation warnings;
  full upgrade/downgrade round trip through 0010 passed.
- After readability-only backend formatting and the added manual-placement race:
  `python3 scripts/test-api-remote.py relicrat-worker tests/test_import_storage.py`:
  **10 passed**, zero skips/expected failures, one existing warning. Covers pure
  preview, quantity-expanded physical copies, exact batch/label scope, pagination,
  unusual text, input/auth/source boundaries, preservation, source evidence,
  replay, whole-transaction rollback and actual PostgreSQL concurrent writers.
- Disposable worker `sh scripts/test-web.sh`: production Next build, TypeScript,
  **29 Node tests** with zero skips/failures, authenticated API smoke and persisted
  photo after API recreation passed. Final-source images were rebuilt on fresh
  disposable volumes before real browser checks.
- With `RELICRAT_TEST_WEB_URL` pointing only to the disposable loopback bridge,
  `RELICRAT_REAL_UI_TEST=1 node --test apps/web/tests/inventory.browser.mjs`:
  **46 passed**; `node --test apps/web/tests/import.browser.mjs`: **2 passed**,
  including 1,915 generated physical copies. Zero skips/failures. The guarded
  empty-inventory real workflow completed before any CSV batches were seeded.
- `node --test apps/web/tests/storage-mapping.browser.mjs`: **4 passed**, zero
  skips/failures on the final rebuilt source. Covers explicit destination creation,
  copy pagination, acknowledgement/double-click protection, all mapped copy states,
  preserved placement, original evidence, stale review, ambiguous mapping and
  ambiguous location creation. Initial fixture columns and a test's page-wait scope
  were corrected; failure logs remain in ignored local evidence. The compact
  radio-control visual fix affects only the new flow; its four scenarios and build
  were rerun afterward. Existing inventory/import suites were not unnecessarily
  repeated for that styling-only adjustment.

Desktop/mobile mapping captures were opened and inspected: compact native radio
choices, wrapped copy identifiers, readable preservation counts and explicit final
confirmation. The 390px check found no horizontal overflow. This is focused visual
verification, not whole-interface accessibility certification. Local evidence is
under `.harness-results/storage-mapping/`; synthetic screenshots are in the
operator checkout's matching ignored evidence folder. No collection data was used
as test input. Backup/restore and live rollout were not run for this increment.

## Read-only barcode camera trial (2026-10-31)

The inline scanner captures video only and lazily decodes UPC-A/UPC-E/EAN-8/EAN-13
on-device. It displays a bounded string and any detected supplement; no form
prefill, persistence, provider call or ownership change. A reading stops the
camera; explicit stop/close, page exit/backgrounding, disconnect, error and a
one-minute limit stop it too. Cancelled runs dispose of late permission responses
and own distinct video elements to avoid interference with subsequent scans.
The scan/stop button stays mounted to preserve keyboard focus; a successful
reading focuses its heading. No API or migration changes.

The locally bundled ZXing browser layer 0.1.5 and decoder peer 0.21.3 replace a
custom decoder and sampling loop while supporting the existing Node 22 images.
Newer pairs requiring Node 24 were rejected before final verification. The
software decoder is needed because native BarcodeDetector is not consistently
available across browsers. No runtime CDN or provider authentication is used.
The existing owner's collection and Mac-loopback bridge were untouched. Private
HTTPS phone access and physical-device autofocus/lighting/permission validation
remain pending, not established by headless camera tests.

Executed checks, generated fixtures and disposable worker projects only:

- In `apps/web`, `npm test`: **31 passed**, zero skips/failures; `npm run lint`
  passed. The package audit reported zero known vulnerabilities for the pinned
  dependency pair. No optional install-script approval was changed.
- Final worker `sh scripts/test-web.sh`: production build/typecheck, **31 Node
  tests**, authenticated HTTP smoke, migration initialization and exact photo
  persistence after API recreation passed. Its own containers, volumes, network,
  tagged images and temporary staging were removed with exit zero.
- Existing browser selection `add-first workflow|storage selection saves once|password-manager autofill`:
  **3 passed**, zero skips/failures. Unselected scenarios were not run. The full
  API and 46-scenario inventory browser suites were not repeated for this
  frontend-only increment.
- `node --test apps/web/tests/barcode.browser.mjs`: **6 passed in Chromium and
  6 passed in WebKit**, zero skips/failures. An independently drawn synthetic
  UPC-A SVG is streamed through a canvas camera into the actual decoder. Checks
  cover leading zeroes, no post/upload/provider requests, draft preservation,
  video-only constraints, rescan, permission denial/retry, cancelled late streams,
  stop/close, page exit/backgrounding, timeout and insecure-context recovery.
  Initial test selector, cross-browser camera-mock installation and continuous
  blank-frame generation were corrected. Failure logs remain private; final tests
  assert the synthetic camera replaces the real API before any scan.
- Two targeted Chromium capture scenarios passed afterward with full-page result
  and active-camera captures at 390px and 1440px. The active feed explicitly labels
  its generated synthetic frame. All four captures were opened and inspected;
  no horizontal overflow was found. These do not establish physical-phone focus,
  lighting, permission-dialog behavior or production camera performance.
- The mechanical design detector returned `[]`. Independent finish review returned
  **ship** for this scanner-only extension and supplied synthetic evidence, with
  no material fixes. The independent documenter confirmed documentation complete;
  the incumbent design-system files were preserved.

Evidence is under `.harness-results/barcode-camera/`; review captures are in the
operator checkout's matching ignored evidence folder. Full API tests, copied
backup/restore, phone network setup and live rollout were not run for this
frontend-only prototype. No claim of phone readiness is made until private HTTPS
and a hands-on device trial are complete.

## NAS private HTTPS adapter (2026-10-31)

A separate fixed-HTTPS-origin frontend preserves the Mac loopback frontend and
cookie scope. A NAS-loopback adapter pins Host/Origin, strips client forwarding
and authorization headers, relays only the HTTPS owner cookie, and enforces
Secure/HttpOnly/SameSite/host-only response attributes using the standard cookie
parser. Tailscale Serve supplies TLS outside the isolated worker. No app API,
migration or collection behavior changed; no provider credentials are in source.
See [the operator guide](private-phone-access.md) and its configuration templates.

Executed synthetic checks:

- `python3 -m unittest discover -s scripts -p 'test_private*py' -v`: **8 passed**,
  covering original Mac bridge regressions and phone authority/framing, duplicate
  headers, body/response preservation, trusted TLS headers, cookie isolation,
  malformed upstream headers/cookies and bounded failure behavior.
- A fresh disposable worker frontend configured with a synthetic HTTPS origin
  and loopback HTTP disabled passed real sign-in, Secure host-only session cookie,
  authenticated inventory/type reads, scanner rendering, hostile Host/Origin
  rejection, refusal of a valid token under the Mac cookie name, and logout
  revocation. No real owner credentials, images or collection rows were used.
- The disposable web harness production build/typecheck, 31 Node checks,
  authenticated smoke and photo persistence after API recreation passed before
  the HTTPS-origin test stack was created. The app source is unchanged from PR50.

Private activation, TLS and resource-cleanup receipts are operational evidence,
separate from these tests. Phone autofocus/lighting and actual browser permission
behavior still require an owner device trial; headless synthetic results do not
establish those. No full API suite was repeated for this adapter-only increment.

The privacy pass removes machine aliases, relay-container names, SSH ports,
identity/known-host paths and engine names from the adapter source. They live in
an owner-only local transport file. The adapter enforces strict SSH host-key
checking and no agent forwarding, and refuses symlinked, foreign-owned,
world/group-accessible or malformed transport files. The final bridge suite is
**10 passed**. This generic configuration does not expose operator values through
HTTP or Git. Public certificate-name disclosure is a separate owner choice.

## Reviewed barcode observations (2026-11-01)

A scanned UPC/EAN remains page-local until **Use barcode**, followed by the
ordinary **Save copy** or **Save details**. Type configs declare the supported
formats. Scans do not identify editions, fill titles or create ownership; camera
frames stay on-device. Saved observations can be replaced/removed, with retained
before/after value, format and supplement in revision-checked edit history.
Main digits participate in the existing literal inventory/group search. Unknown
is empty, leading zeroes survive, and several physical copies may share a code.

Migration `0011_copy_barcodes` is additive. Its database constraint bounds the
observation independently of API validation; upgrade preserves all older columns
and initializes unknown barcodes. Downgrade locks both relevant tables before
checking and refuses current or historical barcode loss, including barcode-only
edit events. Apply migrations and deploy API/web together after a verified backup;
never erase history to bypass the guard. Old clients omitting barcode preserve it.

Executed with generated data and isolated disposable projects only:

- `python3 scripts/test-api-remote.py relicrat-worker`: **258 passed**, 76 existing
  dependency/configuration warnings, no skips/expected failures; full downgrade
  to base and upgrade through 0011 passed. Tests cover strict strings/formats,
  supplements, SQL constraints, private reads/writes, duplicate physical copies,
  search, unchanged identities, corrections/no-ops/removal, stale revisions and
  upgrade/downgrade guards. Older migration tests now account for the extra empty
  column and nullable legacy history fields. Final writer-lock adjustment:
  `python3 scripts/test-api-remote.py relicrat-worker tests/test_barcodes_migration.py`:
  **1 passed**, six existing warnings, full migration round trip passed.
- In `apps/web`, `npm test`: **31 passed** and `npm run lint` passed. The worker
  `sh scripts/test-web.sh` passed production build/typecheck, Node checks,
  authenticated HTTP smoke and exact photo persistence after API recreation.
  Final source was rebuilt after disclosure cleanup and compact spacing changes;
  runtime file hashes for both test images matched the reviewed files.
- `node --test apps/web/tests/barcode.browser.mjs`: initial Chromium **8 passed**.
  After the final small presentation changes, both new intake/edit and failed-save
  scenarios passed again; the additional config-disable/format-rejection scenario
  passed separately. The final **9 scenarios passed in WebKit**, zero skips or
  failures. All use generated camera frames, not a real camera or owner data.
  Tests verify explicit attachment/save, draft retention, reload persistence,
  barcode search/removal history, type-change confirmation and camera shutdown
  when the saved-copy disclosure closes, as well as the existing camera lifecycle.
- `python3 -m unittest discover -s scripts -p test_backup.py -v`: **6 passed**.
  Worker `python3 scripts/test-operator-backup.py` passed a genuine synthetic
  capture, writer restart, source destruction, fresh offline copied restore and
  independent all-row/schema/history/media comparison, including corrected barcode
  and supplement values. All **five damage modes** failed at their intended
  boundaries; exact owned cleanup passed. The restored API/web never started.

Recovery verification exposed two existing issues: an equivalent PostgreSQL
varchar-array cast spelling for the import-source constraint, and an early Unix
socket readiness signal from PostgreSQL's initialization server. The fixture now
recognizes only that exact equivalent import predicate with changed-value/operator
negative controls; restore probes the TCP endpoint actually used by `pg_restore`.
The test now releases each receipt-owned disposable restore before starting the
next to avoid exhausting Docker's network pool alongside retained owner restores.
Earlier failed logs remain private; no broad cleanup or retained-restore removal
was used. The first local Node invocation required loopback access outside the
sandbox; its hung test processes were stopped and the rerun passed. WebKit was
installed into a task-local test directory before its passing run.

All four final full-page intake/saved-copy captures at desktop1440 and phone390
were opened and inspected. The mechanical detector returned `[]`; an independent
finish reviewer returned **ship**, no material findings, at this extension's
scope. Independent documentation added the barcode surface brief and preserved
existing design-system files and historical metadata drift. Physical-phone focus,
lighting, permissions and supplement capture remain unverified. Full inventory,
CSV and storage browser suites were not repeated. Evidence is under ignored
`.harness-results/barcode-intake/`; no owner deployment was performed.

### Configurable album barcode lookup (2026-11-01)

The type-definition config selects an installed provider, bounded mappings/value
translations, result count and cover previews. Album initially uses MusicBrainz;
Comics/Other retain manual intake. Suggestions are read-only until the collector
selects fields into a draft and uses the ordinary final copy/details save.

Validation used disposable synthetic PostgreSQL/media and generated camera/cover
fixtures, never owner exports, photos or scanned owner barcodes:

- `python3 scripts/test-api-remote.py relicrat-worker`: 269 passed, 76 warnings;
  full Alembic downgrade/upgrade passed. After adding extra redirect, compression
  and source-URL boundary checks, the focused command
  `python3 scripts/test-api-remote.py relicrat-worker tests/test_barcode_lookup.py tests/test_collection_types.py`
  passed 44 checks, one warning, plus the migration round trip.
- `npm test --prefix apps/web`: 32 passed; `npm run lint --prefix apps/web`
  passed. Worker `sh scripts/test-web.sh` passed the production build/typecheck,
  Node checks and existing auth/photo smoke. Final source was rebuilt afterward.
- `RELICRAT_TEST_WEB_URL=<private synthetic bridge> node --test apps/web/tests/barcode.browser.mjs`:
  Chromium 15/15 before the final focus guard; final WebKit 15/15, including the
  focus/stale-draft and rescan guards. The six lookup cases were also confirmed
  on Chromium after the draft-focus edits. The independent finish reviewer then
  identified a missing focus handoff in existing-copy editing; intake and
  existing-copy cases passed 2/2 after that correction, including an explicit
  active-focus assertion. No skipped/expected-failing cases in these runs.

An earlier concurrent WebKit run failed three cases during temporary bridge
errors and a draft-focus race. Checks were rerun sequentially after guarding
deferred focus against ongoing manual edits. Earlier logs remain private.
Public protocol probes used a synthetic all-zero barcode and an official API
cover example; both adapter search and cover decoding passed from a disposable
worker container after transient search timeouts. This is protocol evidence,
not guaranteed catalog coverage, service availability or physical-phone proof.

No migration or dependency is introduced. The existing backup/recovery suite and
unrelated inventory/CSV/storage browser suites were not repeated. The optional
API-only egress overlay has not been applied to the live private trial. Full
lookup behavior on that deployment remains a separate rollout check after merge.
Evidence is in ignored `.harness-results/barcode-lookup/`.

All four final intake and two existing-copy full-page desktop/mobile captures
were opened. The detector returned `[]`; the independent reviewer scored its
sole keyboard-focus finding **resolved** and returned **ship** in a verdict-only
recheck. Final runtime hashes matched reviewed API/web sources with no published
ports. The exact disposable test project, images, volumes, network, remote source
and temporary bridge were removed; retained restores and the owner trial were
untouched. Independent surface documentation preserves incumbent design files.

### Direct scan-to-lookup refinement (2026-11-01)

A supported scan for a type with a configured provider now starts lookup without
a barcode-confirmation click, through the same shared scanner in intake and
saved-copy editing. No-provider types retain Use barcode. Match/field review,
manual-text preservation, fallback and final saving remain explicit.

The worker built the production web/API images, ran `npm test` (32 passed) and
`npm run lint` (passed) inside the synthetic web image. Browser validation uses
`RELICRAT_TEST_WEB_URL=<disposable-loopback-bridge> node --test apps/web/tests/barcode.browser.mjs`
with the task's installed Chromium or WebKit executable/cache. Chromium and
WebKit each passed all 16 cases, with zero failures/skips. The independent
finish review returned **ship** with no material findings. The suite
checks automatic lookup in both forms, exactly one request per deliberate
scan/rescan, unsupported formats, canceled scans, provider failure/manual entry,
late responses, unchanged barcode-only flow and save/history boundaries.

Only generated synthetic camera/cover fixtures and disposable data were used.
Eight full-page desktop/mobile captures show automatic results, field review,
filled intake and filled existing-copy forms. The detector returned `[]`; running
images matched changed source files and exposed no host ports. API and recovery
suites were not repeated because API/schema/storage/networking are unchanged.
Physical-phone validation remains after merge/deployment; this change is not
deployed. Evidence: ignored `.harness-results/scan-direct/`.

The first disposable-stack attempt stopped before tests when Docker's predefined
address pool was exhausted. A nonoverlapping explicit private subnet, checked
against existing Docker networks and worker routes, was assigned only to this
test stack. No prior network, archive or retained recovery resource was removed.

### Optional catalog covers (2026-11-01)

Match review offers an unchecked Include catalog cover option. The ordinary final
save commits validated image/source metadata with copy/details, with no automatic
identity link, ownership change, photo replacement or duplicate source import.
See [cover contract](catalog-covers.md) for schema 0012 and downgrade refusal.

Validation used only generated fixtures and disposable databases/media:

- `python3 scripts/test-api-remote.py relicrat-worker`: 288 passed, 81 warnings,
  plus full migration downgrade/upgrade. The initial run exposed an older barcode
  migration test's hard-coded head; it now targets its own 0011 revision.
- Final focused API command with `tests/test_catalog_covers.py
  tests/test_catalog_covers_migration.py tests/test_media_api.py`: 22 passed,
  six warnings, plus migration round trip. Includes real commit acknowledgement
  loss, unflushed-failure cleanup, canonical provider IDs, source/origin checks,
  unavailable covers, stale edits, idempotency and database constraints.
- Worker production build/typecheck, `npm test` (32 passed) and `npm run lint`
  passed. Final API image was rebuilt after conservative file-cleanup changes;
  reviewed final API/web file hashes matched isolated image reads.
- Chromium full browser run: 19 passed, one test selector failed because its link
  accessible name also included image alt text. After correcting the selector,
  the six affected intake/edit/cover cases passed in Chromium and WebKit, with
  zero failures/skips. Full camera regressions passed in the initial run.
- Six desktop/mobile captures of cover review, pending selection and saved
  artwork were opened. Detector: `[]`. Independent finish review: ship, no
  blocking findings. Independent surface documentation preserves global design
  files and clearly marks this increment not deployed.

A copied-backup rehearsal moved the browser fixture into an isolated named-volume
database and proved its complete row/media state equal before capture. The
unmodified backup helper captured six imported covers and physical photos. After
destroying both synthetic sources, the copied backup restored offline with exact
row, migration and media fingerprints; restore application servers never started.
All owned recovery resources were removed. This schema/media rehearsal preceded
the final failure-cleanup-only correction, which passed the focused API checks.
The first harness attempts used the wrong helper function name and then correctly
refused the browser's tmpfs database; no invalid capture was accepted.

Private test-only subnet overrides worked around the exhausted automatic address
pool without deleting old networks/restores or changing deployment networking.
The browser API used a generated-image adapter override in its private test
Compose command; no production test hook or owner/export data was added. API and
backup helper source were otherwise unmodified by these fixture overrides.
Physical-phone validation and deployment remain separate. Private evidence is
under ignored `.harness-results/optional-cover/`.

### Lookup failure recovery (2026-11-01)

This increment keeps search separate from inventory writes: busy, timeout and
network failures explain recovery while preserving the editable draft. The
MusicBrainz adapter permits an eight-second read operation, with a twelve-second
elapsed budget checked at request, header and chunk boundaries. This is not a
hard whole-request timer; an in-flight operation can finish after the budget
before rejection. No automatic retry or new dependency is introduced.

Validation on disposable synthetic data:

- `python3 scripts/test-api-remote.py relicrat-worker tests/test_barcode_lookup.py tests/test_catalog_covers.py tests/test_media_api.py`: 41 passed, one warning; migration downgrade/upgrade roundtrip passed.
- Worker production build/typecheck, `npm test` (32 passed) and `npm run lint` passed.
- Chromium and WebKit, `node --test --test-name-pattern='lookup explains|lookup failure|a changed draft|late lookup|review an album match' apps/web/tests/barcode.browser.mjs`: five passed in each browser, zero failures/skips. Includes retained drafts, busy/timeout/network errors, late-response isolation and explicit final save.
- Source hashes matched the tested runtime. Design detector reported no findings; busy/timeout desktop/mobile captures retain the current theme and layout.

Private evidence is under `.harness-results/lookup-resilience/`. Full API and
backup/restore suites were not repeated: schema and storage are unchanged.
Live diagnostics observed intermittent provider failures; the reported example
later resolved successfully. That does not establish the cause of every earlier
failure or guarantee provider availability. No owner barcode or collection data
is included in fixtures. This change requires a web/API rollout after review;
it needs no migration, credential or network change.

### Mounted provider configuration (2026-11-01)

Observable behavior: an operator can mount complete per-type JSON definitions,
select an installed adapter and its field mappings, restart API and refresh web,
without rebuilding an image. Unknown/malformed/oversized configurations fail
startup instead of silently reverting to another service. Lookup suggestions
remain read-only and ownership remains an explicit save. Shared adapter failure
types no longer require routes or artwork saving to import MusicBrainz.

Validation: `python3 scripts/test-api-remote.py relicrat-worker
tests/test_collection_type_overrides.py tests/test_collection_types.py
tests/test_barcode_lookup.py tests/test_catalog_covers.py tests/test_media_api.py`
reported **84 passed, one warning**, followed by a migration downgrade/upgrade
roundtrip. New checks cover process-startup loading, one-type override/default
restoration, synthetic second-provider dispatch/mapping and no inventory writes,
safe failures, and rejected paths, filenames, IDs, credentials, URLs, duplicate
keys and uninstalled adapters. A task-only private subnet override avoided the
exhausted Docker address pool; it was restored after the disposable stack cleanup.

The optional Compose overlay's resolved model was checked on the worker with
synthetic settings: only API receives the read-only bind and config-directory
variable, host-path creation is disabled, and other services/networks/ports/media
mounts remain unchanged. The first model assertion expected an explicit false
value; Compose omits it during normalization. The corrected assertion checks its
false default. No application containers were started by that model check.

Private evidence: `.harness-results/provider-swapping/`. No provider calls, owner
fixtures, UI edits, browser reruns, full API suite or backup/restore rehearsals were
used for this increment. Config activation on the private trial requires a
reviewed rollout and recovery capture of the mounted definitions. No schema, new
dependency, credentials, provider selection or live deployment is changed here.
MusicBrainz remains the only bundled live-service adapter; synthetic swapping
proves the contract, not a Discogs integration.

### Movies and Blu-ray.com imports (2026-11-01)

Movie observations/preferences/history extend the existing physical-copy model;
`movie.json` defines title-first optional entry and title grouping. The Blu-ray.com
CSV preset previews its digest-bound mapping, preserves every original cell and
creates one owned item per row after confirmation. Disc counts do not expand
ownership. Unknown counts stay unknown; invalid or conflicting UPC/EAN codes
produce notes and remain source evidence. Read [the Movie contract](movies.md)
for exact mapping and migration/recovery requirements. No private export or live
owner inventory was used as a fixture or transferred to the test worker.

Executed checks on disposable synthetic data:

- `python3 scripts/test-api-remote.py relicrat-worker`: **322 passed, 89 warnings**,
  followed by the full migration downgrade/upgrade roundtrip. Includes new Movie
  create/edit/stale-save/history/legacy-omission, preferences/studio suggestions,
  SQL JSON/type/source constraints, barcode checksums/conflicts, transactional
  import retry/provenance and guarded `0013_movies` upgrade/downgrade cases.
- Corrected worker production build/typecheck, `npm test` (**33 passed**) and
  `npm run lint` passed. The fixed private proxy permits only the owner-protected
  studio GET route and bounded Movie lookup/cover paths.
- Chromium and WebKit: `node --test apps/web/tests/movies.browser.mjs`, **two
  passed each, zero failures/skips**. Each exercises Movie setup, title-only
  intake, custom format, retained edits/type changes, a 389-row generated import,
  warning review, retained source rows, exact-file retry and Movie filtering.
- Existing Chromium barcode suite initially passed 19 cases; two artwork-import
  cases required a generated-image server fixture because this isolated stack has
  no external network. With that fixture only in its private Compose command,
  `node --test --test-name-pattern='optional catalog cover|cover-only existing-copy|missing cover|lookup explains' apps/web/tests/barcode.browser.mjs` passed **four**.
- `node --test --test-name-pattern='invalid rows' apps/web/tests/import.browser.mjs`
  passed **one**, covering blocked invalid imports, changed-source preview and
  ambiguous-save recovery. Browser correction runs used separate generated data.
- Final API/web runtime hashes matched reviewed production files. Eight final
  full-page desktop/mobile captures were opened after one studio-proxy correction.
  Detector: `[]`. Independent finish review: **ship**, no actionable findings.

The first focused API run stopped at a preview assertion that expected an absent
optional field rather than its explicit null in the preview. The initial full
run found legacy migration tests assuming the previous column set, a brand test
that should target its own revision and logging disabled by earlier Alembic tests;
those checks were corrected without changing deployed migration history. The
initial WebKit history selector matched multiple synthetic batches; the final
selector opens the latest batch. A local sandbox-bound Node runner was stopped;
the completed Node evidence is the worker run, not the interrupted local run.

A copied-backup rehearsal retained a generated fixture with **1,556** Movie
observations and source rows, **eight** Movie history events, enabled preferences,
and **five** media files including a generated Movie photo. The browser tmpfs
state was first copied to a separate named-volume fixture and proved equal. The
unchanged backup helper captured it; both source projects were destroyed before
restoring the copied bundle offline. Every row, migration and media fingerprint
matched. Restore API/web servers never started, and all owned recovery resources
were removed. A local helper quoting error was fixed before any remote rehearsal
mutation. Explicit nonoverlapping internal test subnets avoided the exhausted
automatic address pool; live networks and retained manual restores were untouched.

Private evidence is under `.harness-results/movies/`. No live Movie import,
provider lookup, physical-phone test or deployment occurred. Migration 0013 needs
a fresh pre-rollout backup and offline restored-copy rehearsal before the live
schema/API/web release; populated Movie evidence prevents automatic downgrade.

### Type before barcode (2026-11-01)

Intake now presents What are you adding? before Scan barcode, within the existing
find form. Scanner/review actions retain explicit button types; only Save copy
submits ownership. No schema, provider selection, theme tokens or API behavior
changes. Existing type-change draft confirmation and scanner cleanup still apply.

Worker production build/typecheck, 33 Node checks and lint passed. Focused
Chromium/WebKit checks use `node --test --test-name-pattern='actual decoder|use a
scan explicitly|a failed copy save|review an album match'
apps/web/tests/barcode.browser.mjs`: four passed in each browser, zero
failures/skips. They exercise actual decoding with no writes, explicit copy save,
failed-save/type-change draft handling and reviewed Album filling. Changed web
source matched the runtime image; desktop/mobile screenshots were opened and
the single design detector returned `[]`. The initial browser launch stopped
before testing because its local Playwright dependency link was missing; the
completed runs use the existing installation. Private evidence is under
`.harness-results/type-first/`. API and backup/migration suites were not repeated
for this change to the form order; physical-phone testing and deployment are separate.

## Collection opening refinement (2026-11-01)

The signed-in initial workspace now leads with saved copies/search and keeps
intake beside it on desktop and after it on mobile. Add a find and the skip link
focus the intake heading. This frontend-only change preserves API/save behavior,
owner theme tokens and ownership semantics; no migration or dependency is added.

Commands actually run from `apps/web`:

- `npm test`: 26 passed, zero failures/skips after rerunning outside the sandbox
  so disposable loopback servers could bind. The first sandbox run stalled and
  was interrupted; it is not passing evidence.
- `npm run lint`: passed TypeScript checking.
- `NEXT_TELEMETRY_DISABLED=1 npm run build`: passed. Next warned about the existing
  untracked root lockfile; it was left untouched. Generated `next-env.d.ts` churn
  was reverted.
- `node --test --test-name-pattern='collection opening|add-first workflow|unreadable/network errors|aborted detail|a saved copy edits' tests/inventory.browser.mjs`:
  five passed, zero failures/skips with the installed Chromium path supplied via
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. The first browser attempt could not find its
  expected browser revision; using installed Chromium resolved that setup issue.

Browser checks used the production web build on loopback port 63112, a temporary
synthetic-only upstream on loopback port 63113, and existing intercepted domain
fixtures. The new check covers desktop/mobile intake-jump focus, visible keyboard
focus, horizontal overflow and zero ownership writes from navigation. Existing
checks covered intake/photo/storage/search, stale reads/pagination, untrusted long
text and copy editing. These are frontend fixture checks, **not** real owner
session/database integration. No API, remote worker, backup/restore or full browser
suite was rerun. No expected failures apply to the five selected cases.

Full-page empty/populated desktop/mobile captures are local ignored evidence under
`.impeccable/review/collection-opening/`. All four were opened and reviewed. The
independent finish review returned **ship** at visual/code scope, with no required
UI fixes, and requested updating the stale design descriptions. Existing design
hooks reported no deterministic findings. No shipping raster assets were added.
This records local implementation evidence, not deployment or production recovery.

## Workspace navigation correction (2026-11-01)

Supersedes the previous collection-opening composition at the owner's request.
Desktop intake is left, collection right; utilities are in the header. Mobile
uses Menu and a collapsed entry disclosure. The redundant intake jump button is
removed. Expanding/collapsing preserves the mounted draft; only Save copy creates
ownership. Settings visibility is lifted to the workspace while persistence,
preview, conflict and authentication paths remain unchanged. Skip for now is
available inside collection setup. No dependency, migration or API change.

Validation from `apps/web`:

- `npm run lint`: passed.
- `NEXT_TELEMETRY_DISABLED=1 npm run build`: passed, including TypeScript. The
  existing untracked root lockfile still triggers the workspace-root warning;
  it remains untouched. Generated `next-env.d.ts` churn was reverted.
- `npm test`: 26 passed, zero failures/skips (outside the sandbox for loopback).
- With the installed Chromium executable in `PLAYWRIGHT_CHROMIUM_EXECUTABLE`,
  `RELICRAT_SCREENSHOTS` set to the local evidence directory, and the same
  temporary loopback synthetic upstream/web preview described above:
  `node --test --test-name-pattern='collection opening|add-first workflow|unreadable/network errors|aborted detail|a saved copy edits|Records setup previews|skip and cancel|Comics setup previews|setup conflict|setup uncertain|unavailable settings' tests/inventory.browser.mjs`
  passed **11 tests, zero failures/skips**. The earlier eight-case run was
  interrupted after seven passes because its existing Comics screenshot helper
  tried capturing the now-collapsed mobile form; the helper now expands it first.
  An initial lint invocation from the repository root failed because package.json
  lives in apps/web; the correctly scoped command passed.

The focused opening scenario checks the left-hand desktop form, mobile disclosure,
unchanged intake and Appearance drafts across closing/reopening, menu Escape,
outside-click and focus behavior, setup cancellation, the skip link, zero writes
from navigation and overflow at 1440, 768, 390 and 320px. Other selected scenarios
exercise saves, photos/storage/search, copy editing, Records/Comics setup and
settings conflict/uncertain recovery. Synthetic fixture checks do not verify real
owner sessions, PostgreSQL or recovery. No API suite, remote worker checks,
backup/restore or full browser suite ran for this frontend-only correction.

Evidence is `.impeccable/review/workspace-navigation/`: empty/populated captures
at all four sizes, plus mobile expanded-entry and open-menu captures. All ten
were opened and independently reviewed. Reviewer `/root/workspace_finish_reviewer`
returned **ship**, with no material UI findings, and confirmed the two additional
empty tablet/narrow captures. The design record is merged to reflect this current
layout; earlier evidence above remains historical. No deployment is implied.


## Workspace layout on the current feature baseline (2026-11-01)

The original local design checkout preceded CSV imports, grouping, Movies and
barcode lookup. Its layout changes were integrated onto the merged PR59 tree
in an isolated worktree rather than deploying that older checkout. API, schema,
dependencies, owner settings and save payloads are unchanged. Mobile intake stays
mounted when collapsed; the existing scanner disabled path stops its camera.

Validation uses only a disposable worker database/media/network and synthetic
records, never the owner's exports or live inventory:

- `npm test`: 33 passed; `npm run lint`: passed. The worker production build also
  passed compilation/typechecking. Initial lint invocations from the repository
  root failed because package.json is under apps/web; scoped invocations passed.
- Selected `inventory.browser.mjs` navigation, save/error, copy-edit, Album/Comic
  setup and Appearance scenarios: 13 passed after correcting the setup screenshot
  locator to target its named region rather than the class shared with CSV import.
- Selected `barcode.browser.mjs`: five passed, including decoding, explicit save,
  failed-save/type-change draft preservation, reviewed Album lookup and the new
  mobile-collapse camera-stop/draft-preservation check. Its mobile setup now
  explicitly expands intake.
- Both `movies.browser.mjs` scenarios passed, including the 389-row synthetic
  import; its collection locator now follows the approved Saved copies heading.
- All three `groups.browser.mjs` scenarios passed with Movie as the default find
  type, using 1,450 synthetic Comics and 465 Albums. The title-field assertion now
  includes Movie's label. Its earlier run timed out on the older three-type regex.
- WebKit responsive navigation passed using its native all-controls Option-Tab
  traversal. The original ordinary-Tab assertion skipped buttons under this
  runner's WebKit keyboard preference; the Chromium checks keep ordinary Tab.
- Three selected WebKit barcode scenarios also passed: actual decoding, reviewed
  Album lookup/final save, and camera stop with draft preservation on collapse.
- The manual design detector returned `[]`; desktop/mobile captures were inspected.
  Navigation also checked overflow at 1440, 768, 390 and 320px.

Commands and initial/retry logs are retained privately under
`.harness-results/workspace-layout-deployment/`. No API suite or new backup/restore
was run for this frontend-only integration. A subsequent deployment must verify
source/image identity, preserve the existing API/database containers and complete
row/media fingerprints, check Mac/private HTTPS access, and retain prior recovery
resources. This section records verification, not an implicit rollout claim.


## Configured Movie barcode lookup (2026-11-01)

Movie's config selects UPCitemdb through the existing registry and reviewed-fill
UI. Only title is exported/mapped; provider brand is not studio, format/edition
are not inferred, and external images/offers/prices are ignored. Review fills a
draft; only the existing final save creates or edits a physical copy. No schema,
dependency, frontend-runtime or live-network change is included.

Verification:

- `python3 scripts/test-api-remote.py relicrat-worker`: **349 passed**, zero
  failures/skips; 89 existing Starlette/httpx and Alembic deprecation warnings.
  Full downgrade to base and upgrade through 0013_movies passed. The disposable
  Compose snapshot used a checked nonoverlapping internal subnet because the
  worker's automatic address pools are exhausted; that temporary test-only edit
  was restored byte-for-byte and is not part of the change.
- Twenty-seven generated-provider cases cover exact UPC/EAN matching, conflicting
  identifiers, leading zeros, canonical deduplication, malformed/bounded fields,
  safe source links, pinned HTTPS transport, redirect/compression/type/size limits,
  timeouts, no-match versus invalid 404s, concurrency/rate/cooldown, swappable type
  configuration, owner-only access, safe errors and unchanged database row counts.
- The independent worker web-test build/typecheck, lint and all **33 Node tests**
  passed. Each of Chromium and WebKit passed **four selected browser scenarios**:
  Movie scan → automatic lookup → reviewed title → one explicit save, provider
  quota/no-match recovery preserving manual text, the existing Album reviewed-fill
  flow, and mobile collapse stopping the camera while preserving the draft.
- These browser scenarios intercept provider replies with generated fixtures;
  neither tests nor fixtures use owner exports or call a live provider. A separate
  one-request protocol probe from a disposable no-port container matched a publicly
  listed Movie barcode. It retained only a sanitized success/count receipt and
  did not create inventory or fetch artwork. This is not a coverage/availability
  guarantee or a physical-phone test.
- Hashes of every changed API runtime/config file matched the reviewed local
  source. `git diff --check` passed. No production UI styles/components changed.

Private evidence is under `.harness-results/movie-barcodes/`. The first browser
stack launcher stopped before transfer because its local evidence path was
relative to the wrong worktree; it resumed with the exact owned directory and
correct absolute evidence path. The API snapshot log is also retained there.
Only the exact owned test projects, their resources/source and temporary bridge
were removed after verification. Live inventory, owner settings, all recovery
resources and the original design checkout were untouched. No new backup/restore
or live deployment was performed; API rollout and phone use follow merge.

## Unboxed workspace — 2026-11-01

Web-only integration of the approved DESIGN_PLAN.md: unboxed intake, compact
shared copy rows, semantic type sections on individual-copy pages and explicit
page-local counts. Existing server groups, queries, ownership saves and Movie
barcode behavior are unchanged. All browser data was synthetic on an isolated
stack; no live collection was used as a test fixture.

Commands actually run:

- `npm test` in the synthetic web image: **33 passed**.
- `npm run lint` locally and in the image: passed.
- `NEXT_TELEMETRY_DISABLED=1 npm run build` via the web Docker build: passed.
- `node --test --test-name-pattern='unboxed type groups|page-local type counts|collection opening|add-first workflow|unreadable/network errors|aborted detail|a saved copy edits|appearance drafts|uncertain appearance|Comics setup previews' apps/web/tests/inventory.browser.mjs`: eight existing cases passed; two new cases initially expected Other finds instead of the configured Other label. Corrected test expectations; both passed in Chromium and WebKit.
- WebKit `--test-name-pattern='collection opening'` within the initial three-case selection: passed.
- `node --test apps/web/tests/groups.browser.mjs apps/web/tests/movies.browser.mjs`: all three group cases and the 389-row Movie import case passed. Movie setup timed out waiting for settings during this combined run; isolated `--test-name-pattern='Movie setup'` rerun passed.
- `node --test --test-name-pattern='review an album match|Movie config automatically|Movie provider quota|collapsing mobile intake' apps/web/tests/barcode.browser.mjs`: **4 passed**.
- Impeccable `detect --json` on CollectionRows, GroupedCollection, InventoryClient and globals.css: empty findings.

New tests cover all four configured types exactly once, notes-only naming, long
unbroken titles/editions, no invented location names, no stale error counts, empty
state, 44px rows, 320/390/768/1440px widths, enlarged text, light/dark/custom compact
themes and preservation of selection plus both drafts across paging. Eight actual
app captures (desktop/mobile, three themes and empty) were inspected. No runtime
changes followed that visual review. Physical phone camera use and manual screen
reader testing were not performed. API tests were not rerun: API, database schema
and collection definitions are unchanged. Other unselected browser cases were not
rerun for this presentation-only integration.

Rollout is frontend-only, with full database/media fingerprints, API/database
container identities, owner environment, private topology and authentication
boundaries checked separately. No new recovery capture is claimed for this UI
change; the prior verified snapshot remains retained. Deployment evidence stays
private and is never committed with inventory or host configuration.

PR63 rollout completed from a1b2b16: both frontends replaced, API/database
container identities and all row/media fingerprints preserved. Mac login 200 and
guest inventory/settings 401 passed; private HTTPS certificate/hostname verification
and the same access boundaries passed, with Funnel disabled and Symphony stopped.
Image-source verification differed only in generated web next-env.d.ts. The exact
owned synthetic stack, source and temporary bridge were removed after success.
Release build initially stopped at its 8 GiB capacity preflight; removing only this
run’s completed synthetic resources allowed the unchanged preflight and build to
pass. Prior recovery resources were preserved. PR63 remains open; this is deployed
source evidence, not a claim that main already contains the change.

## Three-pane layout integration review — 2026-11-02

The designer’s approved layout was integrated onto main at PR63 in a separate
checkout. The original designer checkout and unrelated lockfile remain untouched.
The original replacement would have dropped Movies, CSV import, server groups,
storage filters, configured lookup/covers and structured barcode history because
it started from older source. This integration retains those paths and reuses the
existing scanner, BarcodeInput, CopyDetail and CollectionRows. Quick input does
not append codes to notes or create ownership. Eight-digit format ambiguity is
explicit; repeated review of the same draft does not repeat lookup.

Executed checks (synthetic data only):

- Worker web image `npm test`: **33 passed**, zero skips. A local invocation
  stalled in loopback-server tests under restricted execution and was stopped;
  its interrupted result is not counted as a pass.
- `npm --prefix apps/web run lint`: passed. Production Docker/Next builds passed,
  including TypeScript. `git diff --check`: passed.
- Chromium inventory selection: **11 distinct cases passed** across the final
  selection and focused reruns: `three-pane layout|quick barcode entry|quick lookup|
  unreadable/network errors|aborted detail|a saved copy edits|collection type filters|
  page-local type counts|unboxed type groups|appearance drafts|uncertain appearance`.
- `node --test apps/web/tests/groups.browser.mjs`: **3 passed**, including
  1,915 generated imports, server totals, storage filters, paging and stale reads.
- `node --test apps/web/tests/movies.browser.mjs`: **2 passed**, including 389
  generated Blu-ray.com rows, intake/edit/history and existing Movie filtering.
- Chromium barcode selection `actual decoder|review an album match|Movie config
  automatically|opening phone details`: **4 passed**, including actual decoding
  of synthetic frames and hidden-rail track shutdown without restarting on Back.
- WebKit inventory selection `three-pane layout|quick barcode entry|quick lookup|
  page-local type counts|appearance drafts`: **5 passed**.
- Impeccable detector on the changed UI components/CSS returned `[]`. Nine final
  app captures were inspected: desktop/tablet/narrow detail and Bricks, dark
  desktop/mobile, and empty desktop/mobile. No further visual changes followed.

Initial failures included obsolete Add a find/form-scoped type/region selectors,
Back focus assertions before the animation-frame restoration, whitespace in
category accessible names and shared test settings changing the barcode type.
Fixtures/selectors were updated for the approved flow, deterministic type setup
and explicit focus waits; affected final reruns passed. The isolated synthetic
database was reset before final large-import checks.

A broader existing optional-cover persistence case timed out waiting for saved
artwork on this stack. Its full end-to-end result was not established. A focused
mock-backed test passed unchecked-by-default cover review, staged selection and
exact final create payload; this does not certify external artwork retrieval or
backend persistence. No API/provider implementation changed. Full API, recovery,
physical-phone, manual screen-reader and unselected browser cases were not rerun.

This is a PR review, not a deployment. No live inventory, credentials, schema,
network access, provider default, dependency or canonical brand asset changed.


## Collection authoring validation/preview (2026-11-02)

Read-only pilot; no migration or activation endpoint. The owner boundary protects
both authoring-contract reads and raw JSON previews. The web proxy retains fixed
paths, same-origin POST and actual-byte limits; API streams are independently
bounded to 64 KiB. Strict models reject extra fields, duplicate JSON keys/IDs,
invalid source references, inconsistent counts and built-in replacements. Source
URLs are displayed as plain text, never fetched. Draft JSON is page-local and is
not included in a validation error response.

Focused checks: `PYTHONPATH=apps/api python -m pytest -q
apps/api/tests/test_collection_proposals.py` (26 passed);
`node --test apps/web/tests/api-proxy.test.mjs` (24 passed);
`npm run build` in apps/web (passed, including typecheck).
Browser selection: `node --test apps/web/tests/collection-authoring.browser.mjs`
uses the standard synthetic owner on a disposable loopback test stack.
Full PostgreSQL API/migration/recovery suites are not rerun for this read-only
feature. No claim of activation, installed custom types or live deployment.

The focused browser scenario passed against an isolated local production frontend
and a synthetic API fixture serving the real proposal router. It exercised prompt
download, duplicate-key rejection, file upload, five disabled sample controls,
ten-entry preview and invalidation after editing. Desktop 1440px and phone 390px
captures were inspected with no horizontal overflow. Other inventory endpoints
were unavailable in that fixture; this is not a full inventory regression test.
Initial environment attempts lacked the expected Playwright browser and reused
a dependency tree with different packages; final checks use this branch's own
`npm ci` dependencies and installed Chrome. The local Python environment emitted
a Starlette TestClient/httpx deprecation warning; all 26 checks passed.

Final browser confirmation passed after human-readable shared-field labels and
heading spacing were adjusted. The targeted design detector returned `[]`.
The current theme/control system was retained; no DESIGN.md/token contract
changes were necessary. This scoped visual check is not an accessibility
certification or a physical-phone test.


## Custom collection activation and figures (2026-11-02)

Implemented for review, not deployed. See ADR0011 for the migration0014 contract.
Activation stores immutable definitions/checklists and creates zero owned copies.
Add figure is explicit, transactional and UUID-retry-safe. Custom observations
share the existing Save details revision/history path; omitted old-client fields
are preserved. UI never infers checklist completion or original-release eligibility.

Validation on generated synthetic data only:

- Disposable PostgreSQL Docker harness: `alembic downgrade base`,
  `alembic upgrade head`, `python -m pytest -q`, then another complete empty
  downgrade/upgrade passed: **385 tests**, zero failures/skips. The harness used
  an explicitly verified nonoverlapping internal subnet because worker automatic
  address pools are exhausted. The standard remote wrapper was not used; the
  same API runtime/dependencies and isolated test DB were used via an explicit
  Compose test configuration. Tests include empty activation, exact retry, shared
  type reuse, conflicting definitions, direct-SQL field/membership checks,
  observations/history/search/filter, invalid input and populated downgrade refusal.
- Initial full run: 379 passed / six failures in legacy metadata/migration tests
  expecting the older column/table set. Those assertions now explicitly verify
  new nullable/empty defaults before comparing all old values; the complete rerun
  passed. No deployed migration history was changed.
- `node --test apps/web/tests/*.test.mjs`: **34 passed**, zero failures/skips.
  Production `npm run build` and TypeScript checks passed.
- `node --test apps/web/tests/collection-authoring.browser.mjs`: **two passed**
  with installed Chrome and an isolated production frontend talking through a
  loopback SSH test adapter to the real changed FastAPI/PostgreSQL services.
  Covers plain-URL prompt guidance, upload/parse errors, acknowledgement, empty
  activation, persisted figure, lost-response retry, second collection creation
  during an uncertain save, concurrent same-UUID creates, shared Save details
  history, storage, exact PNG upload/download and reload persistence. Desktop
  1440px/phone390px captures showed no horizontal overflow. First attempt had
  one obsolete screenshot selector after a second disclosure was added; corrected
  selection passed. Unselected inventory/browser suites and physical devices were
  not rerun. An inherited wrap rule was added for long imported collection labels.
- Matching new API image: all runtime Python source hashes matched; the **26**
  focused proposal checks also passed inside that image without source mounts.
- Copied recovery: a fresh synthetic database/media capture restored into a fresh
  offline project; every row/migration/media fingerprint matched, including
  custom definitions, checklist proposals, observations, edit history, locations
  and a photo. No API/web server started on restore. An initial check using the
  older dependency image correctly refused the new migration head; that failed
  restore remains private/stopped. A fresh capture/restore with the matching image
  passed. Successful source/restore projects, volumes, image tag and local test
  listeners were removed by exact ownership; earlier recovery resources and the
  live private app were untouched.
- Scoped design detector returned `[]`. Independent review found and verified a
  fix for uncertain-save target switching, then returned ship for PR review after
  desktop/mobile captures and documentation comparison. Existing DESIGN.md and
  token sidecar remain unchanged. This is scoped review, not accessibility
  certification. Existing TestClient/httpx and Alembic path warnings remain.

Ignored evidence: `.harness-results/custom-collections/`. Live migration,
deployment, owner credentials, public networking and real collection trials were
not part of these checks. Rollout needs a fresh recovery plan and the matching
API/web release; downgrade refuses saved custom collection data.

## Custom field controls and compatible revisions — 2026-11-03

Implemented for review, not deployed; contract in
[ADR0012](decisions/0012-custom-field-controls.md). Synthetic checks used a separate
worker project and disposable database/media, never the owner's collection.

- Full API suite with PostgreSQL and empty `alembic downgrade base` / `upgrade head`
  round trip: **394 passed**, no skips (89 existing dependency/deprecation warnings).
  Focused custom schema/activation/control checks: **45 passed**. Includes direct
  SQL rejection, immutable revisions, legacy import/intake retries, typed history,
  stale versions and incompatible changes; populated downgrade refusal is checked.
- `cd apps/web && npm test`: **35 passed**, no skips, including fixed protected
  definition routes and write-origin boundaries. `npm run lint` and production
  `npm run build` passed.
- `node --test apps/web/tests/collection-authoring.browser.mjs` against the
  disposable production app: **3 passed**. Covers legacy authoring/activation,
  uncertain intake retry, photos/storage, Head Variant text-to-radio review/apply,
  dropdown/boolean/multiple choices, unknown versus No versus None selected,
  readable history, concurrent definition updates and stale edit draft recovery.
  Desktop 1440 and phone 390 captures and overflow checks use synthetic records.
- Fresh `scripts/backup.py` capture with the matching migration-0015 API image
  restored into a new offline disposable project: every table/row fingerprint,
  migration and media matched, including definition revisions and typed history.
  Its API/web servers were never started. Exact successful test resources were
  removed after verification; private receipts remain in ignored harness evidence.

No live deployment, migration, credentials, provider settings or collection data
changed. This was an in-thread review; no independent-agent review was run.
Physical phone/device testing remains an owner trial after deployment.

## Authoring field plan — 2026-11-03

Generated/static prompts now settle controls and exact choice labels before JSON,
using the existing three-question budget. Existing definition labels stay exact;
no implicit text/list conversion. Preview already uses the shared configured
renderer. No UI, schema, migration or live definition change.

`python -m pytest -q tests/test_collection_proposals.py` in a network-isolated
container using the current release dependencies and changed source: **32 passed**,
no skips, one existing FastAPI TestClient deprecation warning. Includes prompt
contract checks and radio/dropdown/multiple-choice JSON preview preserving exact
labels without writes. Full database/browser suites were not rerun for this
prompt-only change. Agent compliance with instructions still requires human
review; automated checks verify delivery/schema/preview, not external-agent output.

## Evidence-link correction — 2026-11-03

Whole single Markdown evidence links can be canonicalized to their validated
HTTPS destination; the existing preview notice reports correction count and
retains pasted text. Preview/activation share the parser, so canonical saved
proposal/retry values remain plain URLs. No fetching, Markdown rendering, schema
migration or frontend change.

`python -m pytest -q tests/test_collection_proposals.py` in a network-isolated
container with current release dependencies and changed source: **45 passed**,
no skips, one existing TestClient deprecation warning. Cases cover canonical
equality, balanced URL parentheses, three-link preview correction, secret-free
errors and rejection of credentials, unsafe schemes, multiple links, prose and
ambiguous wrappers. Full database/browser suites were not rerun for this bounded
parser change; existing activation uses the same canonical parser. Not deployed.

## Owner-reviewed checklist progress — 2026-11-03

Implemented for review, not deployed; [ADR0013](decisions/0013-checklist-progress.md).
All test data is synthetic. Worker tests used a dedicated project/database and
an explicit nonoverlapping internal subnet because automatic address pools are
exhausted. The standard API harness's Alembic/pytest commands ran in that isolated
configuration; no live collection was used as a test fixture.

- Focused PostgreSQL proposal/custom-field/checklist checks: **66 passed**. Full
  `alembic downgrade base && alembic upgrade head && python -m pytest -q &&
  alembic downgrade base && alembic upgrade head`: **415 passed**, no skips,
  89 existing dependency/deprecation warnings. Six checklist tests with additional
  no-op/direct-SQL inactive-copy assertions also passed on a separate fresh
  disposable database. Database guards, retained history, stale revisions,
  duplicates, pagination-independent counts, inactive ownership and populated
  downgrade refusal were exercised.
- `cd apps/web && npm test`: **36 passed**, no skips. Includes new fixed-route,
  method, owner and origin gateway checks. `npm run lint` and production
  `npm run build` passed. No new dependencies.
- Production synthetic browser: `node --test
  apps/web/tests/collection-authoring.browser.mjs`: **4 passed**. Covers existing
  authoring/intake/field-control flows plus explicit pending/confirmed matching,
  duplicates, reassignment/clear, missing filtering, concurrent requests,
  lost-response recovery/history and preserving a separate unsaved details draft.
  The affected checklist scenario passed again after final history/loading copy
  and layout corrections. Desktop1440/phone390 captures and overflow checks passed;
  visual review reused the existing theme and history styling.
- Fresh backup with the matching0016 API image restored every table/row, migration
  and media checksum into a new offline disposable project, including current
  checklist matches and immutable history. Restore API/web servers were never
  started. Private receipts are retained in ignored harness evidence. Exact
  successful test resources were removed after verification.

No independent-agent review or physical-device test was run. This is owner
confirmation of eligibility, not automatic edition authentication. A merged
release still needs a fresh pre-upgrade backup and reviewed0016 rollout; no
live data, credentials, network access or deployment changed during development.

## Custom collections in main browsing — 2026-11-03

Implemented for review, not deployed; [contract](custom-collection-browsing.md).
No migration, dependency, credential or network change. Custom goal UUIDs remain
separate from built-in types, even when names coincide. Read-only name metadata
is computed in the inventory query, never persisted. Old grouped API behavior
remains the default; the new overview explicitly requests split_custom=true.

- Focused PostgreSQL checks: **72 passed**. Full disposable API and empty migration
  round trip: **418 passed**, no skips, 89 existing dependency/deprecation warnings.
  Ran the standard harness Alembic/pytest commands in an isolated worker project
  with explicit nonoverlapping IPAM because automatic address pools are exhausted.
  Tests cover same-name goals, legacy grouping compatibility, composed literal
  search/storage/pagination, Other exclusion, read-only labels and no catalog/
  membership/history mutation. No live collection was a functional fixture.
- `cd apps/web && npm test`: **36 passed**; `npm run lint` and production
  `npm run build` passed. The existing owner/origin/method/byte-bound gateway
  protections apply to unchanged read endpoints.
- **12 affected browser scenarios passed across targeted runs:** four existing
  collection authoring/field-control/checklist scenarios; three new shared-browser
  scenarios; three existing large Comics/Albums grouping/storage scenarios; two
  existing type-filter/save-target scenarios. New cases cover23-copy pagination,
  whole-collection progress, independent drafts, guarded entry navigation,53
  paged choices with failed-page retry/retained selection, long-name wrapping and
  explicit generic-save behavior outside a viewed goal. The long-name case was
  rerun using the configured built-in label. Desktop1440/phone390 visual and
  overflow checks passed with the incumbent theme/native controls. Full unrelated
  Movie/import/barcode browser suites and physical-device testing were not rerun.
- Fresh synthetic copied restore with the matching0016 API image verified every
  row/migration/media checksum, including checklist history and synthetic CSV
  inventory. Its API/web servers never started. Exact successful owned projects,
  volumes and test image were removed; private receipts retained.

This was in-thread review; no independent-agent review was run. API/web rollout
requires review/merge and a fresh recovery capture; live trial unchanged.

## Missing checklist entry to intake (2026-11-03)

Frontend-only follow-up to shared custom browsing: both checklist locations can
open an existing custom-figure draft with a reviewed entry's name. Selection is
by collection UUID and entry ID resolved against a newly loaded definition.
No click-time ownership or checklist write; explicit Add figure and later match
qualification remain separate. Dirty custom title/notes/observations and pending
save payloads cannot be replaced; generic intake/inspector drafts stay separate.

Validation on the production web build and an isolated synthetic PostgreSQL/API
project using the unchanged, verified PR72 API image:

- `cd apps/web && npm test`: **36 passed**, no skips. `npm run lint` and
  `npm run build` passed. Initial sandboxed unit-test attempts could not complete
  their loopback fixtures and were interrupted; the loopback-enabled run passed.
- `RELICRAT_TEST_WEB_URL=<isolated-loopback> node --test --test-concurrency=1
  tests/checklist-intake.browser.mjs tests/collection-authoring.browser.mjs
  tests/custom-browsing.browser.mjs`: **10 passed**, no skips. Cases exercise draft-only entry, both checklist locations, focused
  prefill, explicit save with no automatic qualification, dirty draft protection,
  uncertain same-payload retry, pending/collected actions, stale/oversized names
  and failed-definition-read recovery. Existing custom browsing/authoring and
  checklist regression scenarios are included in the private browser receipt.
- The first browser pass needed a textarea selector correction; an existing
  photo-upload scenario also exposed a missing MEDIA_ROOT in the disposable
  fixture. Only that test environment was corrected; no live settings changed. A reused
  fixture and concurrent SSH adapter reads also caused legacy failures; the final
  regression run uses a fresh synthetic database and serial test files.
- Desktop1440/phone390 action and prefilled-form inspection and horizontal
  overflow checks passed; static design detector reported no findings.
- API/migrations/providers unchanged; the full API suite was not rerun for this
  UI-only increment. The previous release's exact API image passed418 tests;
  current browser saves run against a separate synthetic database, never live
  inventory. No independent-agent review or physical-phone test was performed.

Only the successful run’s exact disposable services were removed; reused release
images were preserved and private logs/receipts retained. No live resources were
changed.

No migration or dependency change. Review/merge precedes deployment; live PR72
remains unchanged. Ownership/checklist identity and server validation stay intact.

## Portable collection definition export (2026-11-03)

Frontend-only saved-collection action: fresh effective proposal read, explicit
six-root-field projection, existing read-only preview validation, then a local
JSON download. Field-control revisions are included; personal inventory and
unsaved drafts are excluded. No new route, schema, dependency or network access.

- `cd apps/web && npm run lint`, `npm test`, `npm run build`: passed; **36 unit
  tests**, no skips. Existing owner/origin/byte-bound gateway protections remain.
- `RELICRAT_TEST_WEB_URL=<isolated-loopback> node --test --test-concurrency=1
  tests/collection-export.browser.mjs`: **3 passed**. Actual downloads match the
  current applied revision, omit synthetic private DTO/copy/draft data, and
  validate through the import review UI without creating ownership. Failed reads
  and invalid nested fields produce no download; switching collections cancels
  the old request. A450-entry definition uses compact JSON within64KiB and passes
  the existing validator. Identifier conflict rules remain explicit.
- Same isolated production build, `tests/checklist-intake.browser.mjs`:
  **3 passed**, including independent drafts, explicit saves, uncertain retries
  and failure recovery. Synthetic PostgreSQL/API only; no real inventory fixture.
- Desktop1440/phone390 export inspection and overflow checks passed; static
  detector returned no findings. No independent-agent or physical-device review.
- API source and migrations unchanged. Full API suite and unrelated import/
  barcode/browser suites not rerun. Browser requests used the verified deployed
  API image against a separate disposable database. No live deployment performed.

Exact successful test services were removed; reused release images were kept.
Private verification, screenshots and cleanup receipts retained. API/container
configuration and owner data were not changed. Review/merge precedes rollout.

## Import as an independent collection (2026-11-03)

Frontend-only optional import mode. The raw source passes the existing bounded
parser first, then only the collection name/ID, type ID and matching type reference
change before a second preview. Original JSON, checklist/source IDs, field
controls and evidence remain. Fresh independent types avoid altering the source
collection's controls. No owned copies or checklist matches are imported.

- `cd apps/web && npm run lint`, `npm test`, `npm run build`: passed; **36 unit
  tests**, no skips. Existing fixed route/origin/auth/byte boundaries apply.
- Browser verification uses a production build plus a separate synthetic
  PostgreSQL/API project with the unchanged verified API image. Four new scenarios
  cover empty independent copies from revised definitions, unchanged source
  ownership/progress, independent field edits, stable revalidation IDs and exact
  retry payloads after an uncertain Create response. They also cover duplicate-key
  rejection before transformation, name/mode review invalidation, source-link
  correction notices, asynchronous file/name edits and copied-document byte limits.
- Four existing authoring scenarios passed: raw JSON/prompt/preview, explicit
  activation and figure retry/photos/history, field-control revisions, reviewed
  checklist progress. The four new cases were rerun after preserving the source
  correction notice. Evidence is retained in private browser logs.
- Desktop1440/phone390 copy-preview inspection and overflow checks passed; static
  detector reported no findings. No independent-agent or physical-device review.
- API source/schema unchanged; full API suite and unrelated browser suites not
  rerun. No real collection used as a fixture and no live deployment performed.

Review/merge precedes frontend rollout; no migration/dependency/provider change.
The existing transactional activation operation supplies same-definition retry
safety. An uncertain response locks definition edits until retry confirms it.

Exact successful synthetic services were removed after verification; reused
release images and all live resources were preserved. Private receipts and
screenshots retained. Eight distinct browser scenarios passed across the runs,
including the four copy cases on the final production build; no skips.

## Private-beta acceptance audit (2026-11-03)

Owner requested the remaining phase-one work. The acceptance matrix and short
hands-on trial are in [private-beta acceptance](private-beta-acceptance.md).
This audit preserves the deployed interface; it does not add another settings
screen or claim owner usability acceptance from headless automation.

The first complete browser pass exposed eleven stale journey assertions after
the progressive-intake/navigation changes and two cover-save cases without an
API-side artwork fixture. Core journeys now open Review item after reload or a
confirmed save, use the current sign-in landing form, and return from the phone
inspector before searching. Artist-first assertions follow the relocated type
selector. Validation, identity, history and uncertain-write assertions remain.
The inventory suite also refuses the private trial's loopback port before login.

`apps/api/tests/browser_server.py` is an explicitly guarded, test-only API
bootstrap. It requires the synthetic-test flag and a `_test` database name;
only the fixed successful candidate receives generated JPEG bytes, while the
unavailable candidate still fails. All real media staging, transactions,
provenance and downloads run. No runtime entrypoint, provider configuration,
schema, theme or dependency changes. See the [browser setup](../apps/web/README.md#browser-verification).

Verification uses current deployed application code as the baseline, a local
production frontend, and a separate PostgreSQL/API project on the dedicated
worker with no published ports. Data is synthetic, the database uses tmpfs, and
media is container-local. Each browser file gets a fresh database/media to avoid
fixed-identifier collisions. The API suite uses its own independent project.
An explicit non-overlapping internal subnet was supplied for the API test
Compose file because automatic Docker address pools were exhausted; the
ordinary suite and migration commands remained unchanged.

- `sh scripts/test-api.sh`: **418 passed**, no skips, plus the migration
  downgrade/upgrade round trip. **89 existing deprecation warnings** concern
  Starlette/httpx and Alembic path separation.
- `python -m pytest -q tests/test_browser_server.py` in a network-disabled
  disposable API container: **3 passed**. The initial attempt used the `pytest`
  executable without the package path and failed import; the corrected module
  invocation passed.
- `cd apps/web && npm test`: **36 passed**, no skips. `npm run lint` and
  `npm run build`: passed on the unchanged application source.
- Syntax/diff checks and refusal of the private owner-trial URL: passed.

Browser command: from `apps/web`, set `RELICRAT_TEST_WEB_URL` to the disposable
loopback production frontend, `RELICRAT_REAL_UI_TEST=1`, and the installed test
Chromium executable; run `node --test --test-concurrency=1 tests/<file>` for each
file below, resetting only the owned synthetic project between files. The barcode
file uses the guarded artwork bootstrap described above. Final per-file results:

| File | Passed | Skipped |
| --- | ---: | ---: |
| inventory.browser.mjs | 51 | 0 |
| movies.browser.mjs | 2 | 0 |
| groups.browser.mjs | 3 | 0 |
| import.browser.mjs | 2 | 0 |
| storage-mapping.browser.mjs | 4 | 0 |
| barcode.browser.mjs | 24 | 0 |
| collection-authoring.browser.mjs | 4 | 0 |
| custom-browsing.browser.mjs | 3 | 0 |
| checklist-intake.browser.mjs | 3 | 0 |
| collection-export.browser.mjs | 3 | 0 |
| collection-copy.browser.mjs | 4 | 0 |
| **Distinct total** | **103** | **0** |

The corrected inventory and barcode files passed complete reruns; other files
passed the initial run. Original failure logs and synthetic snapshots are kept
privately. This is not a claim that the initial run passed. Screenshot inspection
covered desktop1440 and narrow phone320, with automated navigation/theme/overflow
checks at additional widths. Large synthetic imports covered 1,915 CLZ/Discogs
copies and a separate 389-item Movie import. No owner CSV or image was reused.

Chromium only in this audit: WebKit, physical cameras, real catalog coverage and
uncoached owner usability remain unverified. The owner trial remains open. No
application defect was reproduced after repairing the test journeys/fixture;
no live deployment or data migration is needed for these test/document changes.

Exact task-owned synthetic containers/network and Mac test endpoints were removed
or stopped after success; reused images, live services, retained restores and
private failure evidence were preserved. The owner login remained reachable and
guest inventory requests remained unauthorized. Private receipts include final
per-file results, test-source hashes, baseline failures, screenshots and cleanup.

## Operating reliability and replacement-VM recovery (2026-11-03)

Owner authorized the full reliability follow-up: separate operational status,
replacement-environment recovery and less dependence on an available Mac. The
inventory app/interface, schema, owner settings and image identities are unchanged.
[Operating contract](operating-reliability.md); [owner recovery guide](replacement-recovery.md).

Implemented operator tools use the standard library and existing SSH, Docker,
PostgreSQL backup and OpenSSL facilities. NAS user timers collect every five
minutes and capture at 02:30 America/New_York. The existing Mac task remains the
copied-restore/Drive phase. A local read-only operations report has fixed routes,
Host/CSP/no-store boundaries and explicit stale/unavailable states. Historical
project sections remain historical. Native timers were enabled under the existing
lingering user manager; no new administrator privilege or exposed service.

Executed focused checks:

- `python3 scripts/test_worker_ssh.py`: **4 passed**. Existing two-hop and new
  direct-from-NAS modes preserve key/host policy and binary EOF behavior. The
  first local run could not bind loopback under its restricted execution context;
  the permitted rerun passed.
- `python3 scripts/test_operations.py`: **10 passed**. Covers proof flags, age and
  future timestamps, stale remote snapshots, distinct local proof overriding older
  remote rows, missing archives, pointer escapes, metadata-only synchronization,
  incident deduplication/recovery, config permissions and fixed HTTP/Host routes.
- `python3 scripts/test_nas_capture.py`: **5 passed**. Same-day exact-byte reuse,
  altered source/certificate/receipt/bytes, capacity/permissions, lock contention,
  wrong engine and unsafe run identity refuse without live data or SSH.
- `python3 scripts/test_recovery_capsule.py`: **7 passed** using generated keys and
  data. Authenticated GCM succeeds; CBC, bad authentication, broad key permissions,
  traversal/extra/link members, checksums, wrong source and corrupt OCI blobs fail.
- `python3 scripts/test_rehearse_recovery.py`: **5 passed**. Rejects wrong/live,
  nonempty and externally routed engines. Database health failure blocks app startup.
- `node --test apps/web/tests/operations.browser.mjs`: **1 passed**, no skips,
  against a standalone synthetic report server. Desktop1440/phone390/320 overflow,
  historical navigation, literal untrusted text, keyboard refresh and stale HTTP
  failure were checked. An initial keyboard test did not wait for enabled refresh;
  the corrected Enter/response check passed. Screenshots were inspected in bounded
  desktop/phone passes. No inventory record served as a browser/unit fixture.

Real recovery evidence is a separate operator operation, not a feature fixture:

1. The live deployment was pinned by source, Compose/owner/helper hashes, exact
   API/database/web images, private ports, stopped Symphony and capacity. The NAS
   took a genuinely fresh capture with brief writer stop/restart, saved matching
   Git source/images and streamed CMS encryption using only the public certificate.
2. The actual NAS archive was copied to the approved Mac destination. Its full
   SHA256, authenticated envelope/decryption, exact members, every checksum,
   expected source and saved image identities passed. No private key moved to NAS.
3. A separate Ubuntu VM booted a freshly provisioned OS disk/kernel, with empty
   image/container/volume stores. External default routes were removed before
   restore. The official image checksum matched; an initial checksum-list format
   mismatch stopped provisioning before boot and was corrected without bypassing
   verification. Inherited temporary-key permissions were tightened before SSH use.
4. Missing images were deliberately rejected before destination/resources were
   created. Saved images were loaded and matched exactly. The archived source's
   unchanged backup helper restored every row/migration/media checksum. A private
   app test used newly generated temporary owner configuration; login returned
   200, guests 401 and signed-in inventory 200, with no published app ports.
5. `unless-stopped` policy preserved an intentional stop across daemon restart
   while running services recovered. Only after that proof was the policy applied
   to existing live app/VM containers. IDs, start times, images, environments,
   mounts and ports were unchanged by that policy update; no live restart occurred.
6. Exact disposable resources, temporary VM/disk/key and this successful run's
   plaintext staging were removed. Every prior encrypted archive, key and retained
   manual restore was preserved. A new Mac receipt was promoted with cloud status
   **pending**; the prior verified Drive recovery point remains distinct.

Native timer/service verification passed and same-day service invocation skipped
another capture. Unrelated pre-existing user-unit permission warnings were logged;
those units were not modified. Initial setup attempts that refused unknown units
or stopped on private-driver substitution errors are retained, not counted as
success. Actual API/web/guest boundaries and current staging-budget preflight
were rechecked. Private receipts retain source/image identities and scoped cleanup.

No API/Next application suite was rerun in this operator-only change; phase-one
418 API/103 collection-browser/36 web-unit results remain historical evidence for
unchanged app code. The new report and operator logic received the checks above.
Physical replacement hardware, always-on external alert delivery and NAS-owned
Drive credentials remain outside the proved VM scope. Manual validation does not
count as the first genuinely scheduled NAS-assisted Mac-plus-Drive success.

## Collection browse → inspect → edit (2026-11-04, implemented for review)

The approved journey and its limits are in [the behavior contract](collection-journey.md).
This is a focused web implementation, not deployment or a native-client claim.
The original designer checkout and active inventory were not modified.

Validation used generated inventory, an isolated worker Compose project with no
published ports, and a task-owned loopback browser bridge:

- `python3 scripts/test-api-remote.py relicrat-worker` initially refused because
  the worker's default Docker address pools were exhausted, before running tests.
  A private runner applied an inspected unused `/28` only to its disposable test
  network, then ran the unchanged `scripts/test-api.sh`: **422 passed**, no skips,
  158 warnings; downgrade to base and upgrade to `0016` passed. An earlier API
  attempt exposed the new list-only display fields in a strict response assertion;
  the assertion now names those fields while retaining all stored-history checks.
- `npm run lint`: passed. The disposable worker production web build passed.
  Compose used its ordinary Docker builder because Buildx/Bake was unavailable;
  Webpack also reported a cache-serialization warning and Autoprefixer flagged
  the standards-valid `align-items: start` value for mixed older-browser support.
- `npm test`: **36 passed**, no skips. Its synthetic loopback-server tests require
  local network permission; the restricted initial invocation was interrupted and
  rerun successfully with that permission.
- `node --test apps/web/tests/inventory.browser.mjs` with the synthetic URL,
  installed Chromium and `RELICRAT_REAL_UI_TEST=1`: **53/56 passed** in the full
  final-build run. Three old UI navigation/timing assumptions were corrected;
  the affected keyboard, matched-edition and responsive-layout checks then passed
  in focused reruns. All **58 distinct inventory scenarios** passed across those
  runs, including the additional nonzero phone-scroll check; no skipped scenarios.
  The final-build focused run passed its nine existing checks; the added custom
  read-only summary check passed after completing its synthetic definition fixture. Real API cases verified three
  physical copies, shared editions, history, photos, nested storage, settings,
  login/logout and themes. Earlier interrupted/shared-database attempts are not
  counted as successful runs.

The seven focused journey scenarios cover desktop/phone read-first editing,
preserved search/page/draft/focus/scroll, dirty/uncertain replacement protection,
exact storage scope, unavailable reads, authenticated existing artwork with an
honest missing-art fallback, configured read-only custom values, and confirmed photo/location saves without false
unsaved-draft warnings. Browser widths include 1440, 1024, 390 and 320 pixels,
with enlarged-text and theme checks. Synthetic artwork/camera inputs do not
certify physical iOS/Android cameras or native applications.

Five final synthetic captures were inspected. The independent finish review's
focus and documentation fixes received **disposition: ship** in its bounded
verdict pass; that verdict covers those scored fixes, not deployment or unrelated
screens. The single mechanical detector pass returned no findings.

No new dependency, database migration, provider or theme token is required.
The additive list projection uses three bounded queries per nonempty page and
never exposes media paths. Existing image bytes are lazy loaded; image resizing
is deferred. Notes remain read-only where the existing API has no edit operation.
Drafts survive in-app Back within the mounted session, not reload/offline sync.

The related browser matrix passed **53 distinct scenarios**, with a fresh
synthetic database/media per complete file: groups 3, custom browsing 3, Movies 2,
CSV imports 2, storage mapping 4, barcode/lookup/cover 25, collection authoring 4,
checklist intake 3, collection export 3 and collection copy 4. Together with the
58 inventory scenarios this is **111 distinct passing browser scenarios**, not
one all-green invocation; no scenario was skipped. Focused reruns resolved the
older disclosure/navigation assertions. The checklist compatibility regression
was corrected so a checklist save preserves an unsaved details draft. Test setup
now waits for collection choices and closes its browser if setup fails; the
earlier stalled test runner was interrupted and is not counted as a pass.

The two server-side cover cases initially used ordinary API startup, which
correctly could not fetch fictional artwork on the internal test network. Both
passed with the existing guarded `tests/browser_server.py` bootstrap and
`PYTHONPATH=.`; its first missing-module-path startup attempt is retained as a
fixture failure. Real image validation, provenance and transactions remained in
use. The ordinary test API startup was restored afterward. The hidden-editor
camera check passed: Back stops tracks without losing the edit draft or restarting
the camera automatically. Existing saved collection export/copy semantics remain.

Cleanup verified the exact disposable project's containers, volumes, network and
API/web images were removed, then removed its owned temporary worker source.
The task-owned Mac preview bridge is closed. Prior resources and the active
owner trial were preserved; no deployment, live migration or live credential/network
change was made. Durable private logs and final synthetic captures were retained.

## One Collections list (2026-11-04, implemented for review)

Removed the desktop subheading and phone optgroups so built-in and named
collections share one list, with All items first. Scope IDs, paging and ownership
behavior are unchanged. `npm test` passed 36 tests; `npm run lint` and the worker
production build passed (the existing CSS compatibility warning remains).
Five distinct focused browser cases passed across the complete custom-browsing
run and focused reruns: unified desktop/390px choices, both scope kinds, retained
drafts, pagination/off-page selection, failure recovery and All items guidance.
An initial assertion ran before type choices loaded; it now waits for readiness.
The desktop/phone component captures were inspected together. Synthetic stack,
bridge and owned temporary source were removed; live app images stayed running.
No API suite was rerun for this UI-only change. No deployment is claimed.

## Shared collection-aware item intake (2026-11-04, implemented for review)

Validation used synthetic inventory on the isolated worker and an owned Mac
preview bridge. No live inventory was used. The existing API runner passed
422 tests and its upgrade → downgrade-to-base → upgrade migration round trip.
`python3 scripts/test-api-remote.py relicrat-worker` initially encountered Docker
automatic subnet exhaustion; the existing `sh scripts/test-api.sh` then passed
with a measured non-overlapping disposable test subnet. No networks were pruned.

Web unit tests passed 36 tests. `npm run lint --prefix apps/web` and the isolated
production build passed; the existing CSS alignment compatibility warning remains.
Nine focused `item-intake.browser.mjs` cases passed together with no skips:
scoped entry, All items destination/draft preservation, custom typed membership,
Back/scroll, provider failure/no-provider entry, ordinary uncertain writes, custom
same-request retry/double submit, optional cover on rejected save, interrupted
custom loading, and actual stale-definition/reload/review recovery.

The existing inventory browser suite has 53 distinct passing cases across its
main run (50 passing) and three corrected-case rechecks. This was not one fully
green full-suite invocation. Five optional integration cases were skipped:
shared-edition/photos/nested-storage persistence; Records reload; Comics reload;
real theme persistence/stale-save recovery; and factory login palette. Seven
browse/detail/edit/Back journey cases passed and are included in that count.
Other feature-specific browser suites and physical phone/camera certification
were not run. Chromium desktop, 390px phone-width and dark-theme captures were
reviewed; earlier failed assertions and bridge-startup failures remain in private
evidence. Independent finish review resolved its three scored issues and returned
ship for this change, without deployment approval.

The exact owned test project's containers, volumes, network and local images
were verified removed, along with its temporary worker source and Mac bridge.
Prior resources and the deployed owner trial were preserved. Private logs, review
receipts and final synthetic captures are retained outside Git. No API/schema,
dependency, live migration or deployment change is included.

## Focused item viewing and editing (2026-11-04, implemented for review)

The approved concept is implemented using the existing details endpoint, field
controls, photo upload and storage assignment. The copy occupies the browser's
content area; browsing stays mounted. No migration, API contract or dependency
change. Notes remain read-only and storage/photos remain independent writes.

Executed on an isolated worker stack with synthetic inventory and no published
ports: `sh scripts/test-api.sh` passed 422 tests and its migration upgrade →
downgrade-to-base → upgrade sequence. A measured non-overlapping test subnet was
used for the disposable runner. `node --test tests/*.test.mjs` in the web image
passed 36 unit tests. `npm run lint --prefix apps/web` and production builds
passed; the existing CSS compatibility warning remains.

`node --test --test-concurrency=1 apps/web/tests/item-edit.browser.mjs` exercises
real synthetic API writes: Albums/Comics/Movies, separate storage/photo preservation,
Back drafts/search, a committed response lost in transit with locked inspection,
and custom controls/cleared boolean/definition revision recovery. A focused
cancel-and-reopen assertion verifies that both a radio choice and cleared boolean
are discarded on confirmed Cancel, while definition reload still preserves them.
Seven existing browser cases selected with `--test-name-pattern='^journey:'`
passed for collection scope, artwork, guarded replacement, photos/storage,
nonzero phone scroll and custom read-first observations. The full legacy browser
suite and other feature-specific browser files were not run in this increment.

Early runs retained private evidence: one custom assertion matched two “Not
recorded” elements and was scoped to its boolean group; a rebuilt test container
initially used the wrong preview origin, and the legacy runner needed the explicit
installed Chromium path. Those test-environment failures did not affect the owner
trial. Independent review found a custom Cancel reset omission; it was corrected
without resetting drafts during field-definition reload.

Desktop and 390px runtime captures were inspected together. Additional 320px and
the actual After hours preset were checked; this is Chromium responsive evidence,
not physical phone or camera certification. Logs, screenshots and exact synthetic
cleanup evidence are retained privately. Review and merge precede deployment.

Final focused browser run passed all four cases with zero skips; the seven existing journey cases also passed. Independent review scored its cancellation fix resolved and returned ship at that scope.

### Item photos and storage (November 5, 2026)

`npm run build`, `npm run lint` and `npm test` passed in apps/web (36 Node
checks). With the isolated owner fixture and installed Chromium, eight targeted
cases in `tests/inventory.browser.mjs` passed for photo selection, upload,
immediate location changes, pagination, stale revisions and ambiguous responses.
The upload test confirms that inspection shows the newly saved physical photo,
and that a failed reload keeps the selected file. All four cases in
`tests/item-edit.browser.mjs` also passed with the real disposable API and
PostgreSQL during the implementation. The final layout was inspected at desktop
and 320px widths. The full legacy browser suite and API pytest were outside this
web-only verification. Review and merge precede deployment.

### Unified collection management (November 4, 2026)

The approved management concept is implemented for review. See
`docs/collection-management.md` for its behavior and recovery boundaries.
No owner inventory was used and no deployment was performed.

Executed checks on an isolated worker project with a measured non-overlapping
network and disposable synthetic database/media:

- `sh scripts/test-api.sh`: 422 passed; upgrade → downgrade to base → upgrade passed.
- `node --test tests/*.test.mjs` in the built web image: 36 passed.
- `npm run lint --prefix apps/web` and the production Compose web build passed.
- `node --test --test-concurrency=1 apps/web/tests/collection-management.browser.mjs apps/web/tests/item-edit.browser.mjs`:
  11 passed, zero skips. Seven management cases cover scoped/global preferences,
  real prompt download, JSON correction, acknowledged empty creation, shared-field
  compatibility, lost-save inspection, exact independent-creation retry, failed
  pagination, retained drafts, keyboard transitions and phone navigation. Four
  existing focused editor cases cover built-in/custom edits and recovery.
- Seven existing inventory cases selected with `--test-name-pattern='journey:'`
  passed for collection scope, artwork, storage/photos, guarded drafts, read-first
  custom details and nonzero phone Back position.

An early management assertion used the wrong built-in row label and was corrected.
The first editor regression run exposed a hidden duplicate phone selector from the
management rail; the rail now omits that unused selector. Independent review found
missing focus handoffs between hidden panels; task headings now receive focus and
the added keyboard test verifies subsequent Tab navigation. The corrected combined
run passed all 11 cases. The full legacy browser suite, other feature-specific
browser files and physical phone/camera checks were not run in this increment.

Light desktop/390px and additional 320px/actual dark-preset captures are private
responsive-browser evidence. The existing CSS compatibility warning remains;
there is no API, migration, dependency or theme-schema change.

After a second review finding, the management rail became a normal-flow grid item
so a long collection list contributes to page height rather than overlapping the
footer. The seven management cases passed again after that correction. Final
light/dark desktop and phone captures include 16 additional synthetic collections;
320/390/1440px checks found no horizontal overflow or sidebar/footer overlap.
An intermediate capture with a settings-load error was retained separately; final
captures waited for successful settings/type reads (both HTTP 200 JSON). Independent
review returned `ship` for the scored focus, phone-selector and sidebar/footer
fixes. Documentation review required no further corrections. Logs, captures and
exact synthetic cleanup evidence are retained privately.

### Photos/storage and CSV concepts (November 4, 2026)

The owner requested PR82 deployment and the next two visual-first journeys.
The [interactive proposal](design/proposals/photos-storage-import-2026-11-04/README.md)
extends the existing interface system with fictional browser-memory state only.
It is separate from deployed PR82 and does not implement the new application UI.

A local Chromium interaction script passed: photo selection versus explicit
upload, rejected/unknown-upload retention and separate saved-photo inspection,
last-confirmed location during unknown moves, immediate location confirmation,
independent location creation, Back-retained drafts, all three CSV presets,
review acknowledgement before copy creation, exact-file reopen, lost-response
inspection without another import, source invalidation, unsupported fictional
file rejection, and reviewed CLZ storage mapping with preserved placed copies.
Requests were checked: no API request or non-GET request was made. No private
export or owner photo was used; the image fixture is a labeled canvas test card.

Twelve PROPOSED captures cover desktop 1440px, phone 390px, additional 320px,
normal/recovery/result views and the existing After hours palette. No horizontal
overflow was found. The one detector pass reported dark-palette and small-type
advisories: dark colors now match `theme_values.py`; .95/.85rem remain intentional
native-control/hint sizes within this incumbent extension. No detector rerun or
global design-system/sidecar repair was performed.

Independent review found a dark-variable inheritance issue. Explicit body
foreground/background and containment of the final collapsing margin corrected
the unreadable text and light bottom strip. The same desktop/phone dark views
were recaptured. Sampled dark text/control/notice contrast is at least 10.57:1,
and body coverage reaches the full document height with fractional-pixel rounding.
Every shipped screenshot has embedded origin metadata; scan: 12 rasters, zero
missing. These are concept interaction/responsive checks, not application/API
verification or physical phone/camera certification. App unit, API and full
browser suites were not rerun for this proposal-only change.

PR82's separate operator rollout used merged `147cb6d`, verified archived web
source bytes against the built image, freshly captured the existing data and
verified an offline copied restore before switching both frontends. The API,
database container, all row/media fingerprints, owner settings and private
network boundaries were preserved. Mac/private-HTTPS login/guest checks and all
13 operating checks passed; backup/monitor pins were updated and prior recovery
resources retained. No migration, new port, credential change or new verified
off-site backup is claimed. Exact rollout receipts remain private.

Final concept review scored the dark inheritance/ground fix resolved and returned
`ship` at that scope. Documentation review required no changes. The proposed
journeys still require owner visual review before their two application PRs.


### Guided CSV import (November 5, 2026)

`npm run build`, `npm run lint` and `npm test` passed in apps/web (36 Node
checks). With a fresh disposable API and PostgreSQL, Chromium exercised
`tests/import.browser.mjs` and the Blu-ray.com import case in
`tests/movies.browser.mjs`. These runs covered 1,915 CLZ/Discogs copies, 389
movies, invalid rows, original source rows, duplicate prevention, a confirmed
import followed by a history outage, and inspection of the exact file after a
committed response was lost. The CLZ mapping suite exercises reviewed moves
and preserves existing placements. Desktop and phone-width captures were
inspected. This is web verification against synthetic data. The full legacy
browser suite and API pytest were outside this increment.

### Collection-first phone navigation (November 5, 2026)

The production web build, TypeScript check and all 36 Node checks passed.
Eleven focused Chromium cases passed against fixtures and an isolated synthetic
API/PostgreSQL stack. The phone case covered the opening list, visible saved
copies, search, storage/grouping controls, return focus, scoped intake and
imports in Menu. Related cases covered nonzero scroll, drafts, collection
pagination, group retries, and real synthetic photo and storage writes.
Desktop, 390px and 320px captures were reviewed. The focused group retry case
was made independent of the large-import fixture in a different test. The full
legacy browser suite, API pytest and a new physical-phone trial were not run.

### Whole-collection sorting and filters (November 5, 2026)

The PostgreSQL suite passed 424 tests, including stable ordering across pages,
missing artist ordering and natural comic issue ordering within a series.
`python3 scripts/test-api-remote.py relicrat-worker` completed the disposable
upgrade, downgrade to base and upgrade. The first attempt stopped at network
creation because the worker's automatic address pool was exhausted. The successful
run used a measured unused subnet in a temporary test Compose copy.

The production web build, TypeScript and 36 Node checks passed. Six focused
Chromium cases passed, including a real synthetic API-backed test of two sorted
pages, clearable search/storage, 320px Covers with missing art and two editions,
and returning to the same sorted page. Desktop and phone captures were reviewed.
No physical-phone run or deployment is claimed.

### Possible duplicates across CSV imports (November 5, 2026)

The disposable PostgreSQL run passed all 25 CSV import and storage tests and
completed upgrade, downgrade and upgrade. The worker's automatic subnet pool was
full, so the successful run used a measured unused subnet in a temporary test
Compose configuration. The production web build and 36 Node checks passed.
A focused Chromium run exercised the comparison against real synthetic imports,
including the two editions, current physical storage, and opening the selected
copy. The desktop and 320px phone captures were inspected. The full API and
browser suites and a physical phone trial were outside this increment.

### Duplicate decisions (November 6, 2026)

The full disposable PostgreSQL suite passed all 426 tests, followed by downgrade
to base and upgrade to head. The worker used an unused subnet in a temporary
test Compose configuration. The duplicate lifecycle test covered stale writes,
exact-request retries, pair scoping, dismissal, archive, and undo from the other
import. It verified that the original copy ID, CSV row, and photo bytes survive.
The production web build and 37 Node checks passed. Chromium checked the comparison at desktop and 320px widths, then exercised
Keep both, archive confirmation, and Undo at 320px using synthetic imports. The full legacy browser suite was outside this change.

### Duplicate review before import (November 6, 2026)

The disposable PostgreSQL run passed all 40 CSV import, storage and movie tests,
followed by downgrade and upgrade. The review test verified evidence recheck,
whole-row skipping, original row numbers, no-op rejection and exact-file retry.
The production web build and 37 Node checks passed. Chromium checked the preview
at desktop and 320px widths and exercised a partial import with synthetic data.
The full API and legacy browser suites were outside this increment.


## Post-v0.1.0 Linux release regression · November 19, 2026

PR #145 adds a second `linux-install` matrix lane, preserving the existing
`Private Linux Compose install` check name and adding
`Private Linux Compose install (v0.1.0 upgrade)`. Both use clean Ubuntu 24.04
runners, synthetic fixtures and the private `compose.linux.yaml` runtime.
The upgrade lane pins v0.1.0 to
`373873e58e495e09c7e064134909b66266c9692e`; it never uses a moving tag to choose
the baseline. The baseline's own browser test populates both layouts before a
backup and migration. `scripts/linux-upgrade-state.sql` fingerprints pre-existing
domain fields, leaving out the three Games fields added by migration 0020 and the
`games_enabled` setting added by 0022; psql stops on errors. After migration the current browser test
checks original copies and photo bytes, then a fresh fixture suffix exercises
current CSV/game behavior. Recreation verifies persistence again.

Validation: [all five CI checks](https://github.com/bclark/relicrat/pull/145/checks)
passed for the initial candidate. A separate empty Ubuntu VM ran the four-test
current Linux browser suite and the two-test published-baseline suite. Both
original-layout checks passed after upgrade, with the two inapplicable Games
tests explicitly skipped for v0.1.0 fixtures. Physical Android Chrome verified
clean intake/photo/box/search, the CSV shortcut/preview/import, and original UUID,
location and photo bytes after upgrade. See [release evidence](release-readiness.md).

Local `npm test --prefix apps/web`: 37 passed. The 11 operations tests initially
failed in the restricted Mac sandbox because their localhost server could not
bind; the socket-enabled rerun passed. API/migration tests ran on disposable
PostgreSQL in CI. No real inventory, deployed services or backup archives were
used. This adds no runtime dependency or database migration.


## Bulk copy movement · November 20, 2026

[PR #147](https://github.com/bclark/relicrat/pull/147) extends collection/search
results with reviewed, page-scoped selection and atomic movement. One existing
location event is staged per changed physical copy; all selected revisions are
validated under UUID-ordered PostgreSQL row locks before any move. Inactive,
missing or stale selections reject the entire batch. Same-location copies add no
history. Read-only agent credentials are denied the new POST route.

Validation on clean GitHub runners:

- `sh scripts/test-api.sh`: **447 passed**, with migration downgrade to base and
  upgrade through 0021. The seven new bulk tests cover exact copy identity,
  catalog/release links, photos, movement history, unchanged destinations, invalid
  or unavailable selections and overlapping batches. Existing auth coverage also
  rejects a bulk write with the read-only credential. No API tests skipped.
- `npm test`: **37 passed**; gateway tests include the fixed POST-only bulk path.
  TypeScript and production build passed.
- `node --test tests/bulk-move.browser.mjs`: **two passed**, desktop1440 and
  mobile320. The journey checks entry/review/cancel/error/reload focus, explicit
  confirmation, reopening an already inspected copy, persistence after reload,
  exact movement history, one externally moved selection causing full rejection,
  a fresh review with one unchanged copy, and a committed request with a lost
  response. No automatic retry or duplicate event occurred. No bulk cases skipped.
- Both existing Linux Compose lanes also run: clean install and populated
  immutable-v0.1.0 upgrade/recreation. Their old-fixture phase intentionally skips
  the two Games cases; the current fixture phase covers them separately.
- Six loaded selection/review/conflict screenshots were inspected at both widths;
  the independent full finish review returned **ship**. The one detector pass
  returned no findings. Existing DESIGN.md/theme tokens remain unchanged.

`python3 scripts/test-api-remote.py relicrat-worker tests/test_bulk_moves.py`
could not start its disposable database because the worker's default Docker
address pools were exhausted. That attempt ran no API tests, cleaned its owned
image/temp files, and changed no live networks. PostgreSQL verification above
ran on clean Ubuntu CI instead.

Initial browser assertions confused the edit-history and movement-history
summaries; they were corrected. Screenshot debugging independently reproduced
Chromium's temporary 1px viewport during beyond-viewport capture, which crossed
the responsive breakpoint and remounted the selection. The final capture helper
keeps width fixed, freezes only the existing computed minimum height, expands
height for the full document and restores it afterward. Functional assertions
remain intact, including the retained stale-error state after capture.

All fixtures are synthetic. These are desktop/mobile Chromium viewport checks,
not physical phone/camera or iOS testing. No runtime dependency, migration,
production deployment, retention deletion or backup-resource change is included.
See the [bulk-move contract](bulk-copy-moves.md).

### Bulk move review corrections · December 25, 2026

Two release-review findings (RAT-1) were reproduced in the browser on
`d77d8baf47689c11d38c2ba65c29e94b0ab5cc10`, then corrected: selection jumped to
page one, and a move saved after the destination's reviewed path had changed.
The move request now requires the reviewed path. No migration or dependency.

Validation in a Linux container with disposable PostgreSQL 17, Python 3.13 and
Chromium, using synthetic records only:

- `python -m pytest`: **458 passed**, then downgrade to base and upgrade to 0021.
  In a scratch copy without the new row locks, all three concurrency cases failed.
- `npm test`: **37 passed**; type check and production build passed.
- Desktop 1440 and mobile 320 browser cases passed: bulk moves (6), location
  browsing and audits plus phone sorting (7), and the CI CSV import subset (4).

Not run locally: `scripts/test-api.sh`, the Linux Compose lanes and the MCP smoke
test, which CI runs. No physical phone or iOS testing.

### House Colours app frame · December 29, 2026

RAT-34. The app frame, `frame` theme color, migration 0024, lettering, rat and Archivo.
All runs used synthetic data, disposable PostgreSQL 17 databases and Chromium on Windows.

- API suite, in four shards that each had their own database: **544 passed**.
- `npm run lint` and `npm run build` passed. `npm test`: **79 passed, 1 failed**; the
  failure is the known Windows symlink restriction in `postcss-security.test.mjs`.
- `tests/app-frame.browser.mjs` (**27 passed**) covers the bars, Back, More, every guard,
  covered content, the keyboard, safe areas, reduced motion and outside hosts.
- `tests/look.browser.mjs` (**3 passed**) measures contrast, smallest text, target size and
  spacing at 412, 800 and 1440px, 100% and 150% text, light, dark and compact density.
- Passed with no failures: after-save 56, appearance 18, browse-sort 3, bulk-move 16,
  checklist-intake 4, collection-management 9, first-run 27, groups 3, import 21,
  item-edit 88, item-intake 135, item-intake-drafts 86, item-intake-fields 43, item-page 17,
  location-audit 25, location-browse 14, screen-history 38, storage-mapping 4.
- Failing before this change and still failing: inventory 25, collection-authoring 4,
  collection-copy 4, collection-export 3, barcode 2, custom-browsing 2, movies 1 and
  operations 1. `theme-transfer` needs a prepared server and was not run.
- The inventory owner-login case fails now and then: first-time setup can open just after
  Add is pressed. The unchanged base shows the same race.
- The existing debug Android app on an Android 17 emulator: system bars, keyboard, Back,
  More and turning sideways. It showed the top bar covering part of a field when 126px of
  the page was left; the bar now scrolls away there, and a test covers it.

Not run: the backup and restore script, the Linux install browser file, the Linux
container web checks, a physical phone, iOS, and WebKit.

#### After review · December 30, 2026

Two reviews asked for changes. Each problem was reproduced by a failing test first.

- More could cover a running or unclear save. Everything in it except Sign out now uses
  the same leave check as the four buttons, and so does Import CSV.
- Item titles in lists were 14px and in a contents check 14.4px. They are 17px, and
  `look.mjs` measures them. Its 150% runs had not enlarged anything; they now check the
  root size first and include 800px. Titles were the only problem found.
- A field and its label could stay under the top bar after a sideways keyboard closed.
  A test covers it, and three fields on the Android 17 emulator came back into view.
- A failed sign-out could go unseen behind a full-screen task or a closed More.
- `theme-transfer` passed its export and import phases on two clean disposable stacks,
  not on the Linux install. The saved and exported theme has the derived frame `#0E1727`.
- The app follows Android's text size setting. A desktop browser's own default text size
  does not change it, because the root size is fixed at 16px.

`npm run lint` and `npm run build` passed. `npm test`: 79 passed, and the known symlink
case failed. No API file changed, so the API suite was not repeated. Browser files with no
failures: app-frame 42, look 3, after-save 56, appearance 18, browse-sort 3, bulk-move 16,
checklist-intake 4, collection-management 9, first-run 27, groups 3, import 21,
item-edit 88, item-intake 135, item-intake-drafts 86, item-intake-fields 43, item-page 17,
location-audit 25, location-browse 14, screen-history 38, storage-mapping 4. The eight
files that fail on the base fail in the same cases and numbers as above. All but one stop
at the same line; the page-local type counts case in inventory gets further than on the
base. Two inventory cases fail now and then: owner login, and focus after a phone edit.
The second also failed in one of two runs of the unchanged base.

#### After the second review · December 30, 2026

Each problem was first reproduced by a failing test in the full app.

- A failed sign-out opened More behind an open move review, or was cut off beside a
  keyboard. It is now a small modal dialog. Tests hit-test its first and last line over a
  review at 412x915, 360x640, 740x360, 412x97, 740x97 and 915x126, at 100% and 150% text,
  and over whole-screen tasks, a draft, and a move that is running or ends meanwhile.
- Turning a phone while its keyboard closed left the field or its label covered in 22 of
  48 tried positions, and now in none. A turn with nothing covered moves nothing.
- Closing More or turning the phone while sign-in loaded after Sign out left a blank page.
  Tests delay `/login` through a click outside More, a turn, a narrower window, Escape,
  one Back and two, and send one logout.
- A `screen-history` test typed before the field had focus. It waits now.
- On an Android 17 emulator the message covered the review, Back removed only it, and a
  field came back into view after a turn. Back needs real taps there: Android skips
  history entries made without one.

`npm run lint` and `npm run build` passed. `npm test`: 82 passed, and the known symlink
case failed. `theme-transfer` passed both phases. Files with no failures have the counts
above, except app-frame, which now has 51. The eight files that fail on the base fail in
the same cases, and inventory's owner login case failed as well: on a fresh database it
races the first-run setup offer, on the base too (3 of 6 runs), and it passes 8 of 8 on
both once setup is skipped. The 390px sign-out after a save and the changed
`screen-history` case each passed 15 of 15.

### Home on phones · December 31, 2026

RAT-35. Search, New arrivals, To sort out and Collections in place of the collection links
at 760px and below. Synthetic data, disposable PostgreSQL 17 databases and Chromium on
Windows. No API file changed, so the API suite was not repeated.

- `npm run lint` and `npm run build` passed. `npm test`: 82 passed, and the known symlink
  case in `postcss-security.test.mjs` failed.
- `tests/home.browser.mjs` (**11 passed**) covers each part with nothing, one and many
  things, slow and failed reads, a collection without items, long names, more than one
  page of collections, Back to the same position and control from every destination, an
  ended session, the keyboard in the arrivals row, and no sideways page scroll at 320 and
  412px.
- `tests/look.browser.mjs` (**3 passed**) now also measures Home while it loads, when every
  part failed and without items, in light and dark at 100% and 150% text. It found Import
  CSV 4px from the search field when Collection tools was open on Home; the gap is wider.
- Tests that opened collections from the old phone Home were changed to the new one. The
  phone home case in `inventory`, which failed before this change, now passes.
- Browser files with no failures: app-frame 51, after-save 56, appearance 18, browse-sort 3,
  bulk-move 16, checklist-intake 4, collection-management 9, first-run 27, groups 3,
  import 21, item-edit 88, item-intake 135, item-intake-drafts 86, item-intake-fields 43,
  item-page 17, location-audit 25, location-browse 14, screen-history 38, storage-mapping 4.
  One item-intake-drafts case failed once on a busy computer: typing in a custom collection
  while its fields load, at 390px. It then passed 38 repeats, and the whole file passed again.
- Failing before this change and still failing in the same cases: inventory 24
  (25 when its owner login case loses the race described above),
  collection-authoring 4, collection-copy 4, collection-export 3, barcode 2,
  custom-browsing 2, movies 1 and operations 1. Their later steps are not proven here.

Not run: the Linux install browser file, a physical phone, iOS, and WebKit.

#### After review · December 31, 2026

Each problem was first reproduced by a failing test on the reviewed commit.

- One answer of nothing, with the other read failed or slow, showed the empty collection. It
  now takes both. A test covers all nine mixes of empty, failed and slow.
- Late answers moved rows already on screen by up to 179px. A test now follows every control
  on Home frame by frame, with each read slow in turn (300 and 1700ms), ending in rows,
  nothing or a failure, at 320 and 412px and 100% and 150% text. None moves.
- Turning a phone while sign-in loaded started Home's four reads. It starts none now, and the
  collection rail is kept behind the phone layout again instead of reading on each turn.
- Two item-intake cases at 390px failed now and then while waiting for `/login`. Closing More
  on a turn steps back in history, which can cancel the first load of sign-in; the app then
  starts it again and arrives. The old wait took the canceled load for a failure, on the
  base too (2 of 16 runs, 4 of 16 on the reviewed commit). The tests now wait for the sign-in
  page itself, which passed 16 of 16 runs on the base, the reviewed commit and this one.
- Collections on Home have their count in the accessible name. Every built-in collection in
  Manage collections has Browse collection. The look test found the two buttons too wide at
  800px with 150% text; they wrap now.

Lint and the build passed. `npm test`: 82 passed, and the known symlink case failed. Files
with no failures have the counts above, except home 18 and collection-management 11. The
inventory and custom-browsing files fail in the same cases as above. Not repeated:
barcode, checklist-intake, storage-mapping, collection-authoring, collection-copy,
collection-export, movies and operations.

Still open: when nothing was saved in the app since Home was last shown, Back shows the earlier
rows at once. If a read then fails or brings a change made elsewhere, those rows can move.

#### Second review round · December 31, 2026

RAT-46 (full-width item page and Add an item) was merged in. Late new arrivals now appear by
themselves in the space of their placeholder, without a button. The movement test also checks,
for arrivals that take 1700ms at 320 and 412px and 100% and 150% text, that the part keeps its
height with long names, nothing and a failure; that every line of text on a late card is
whole; and that the full name is in its accessible name. A copy of the app without the limit
on lines fails that test. Another test holds a press on a placeholder and focus in the search
field while the cards arrive: nothing opens, and focus stays.

Lint and the build passed. `npm test`: 82 passed, and the known symlink case failed. Browser
files, each on a fresh database, with no failures: home 19, look 3, app-frame 51,
screen-history 38, first-run 27, after-save 56, collection-management 11, item-page 25,
item-edit 88 and item-intake 135. The other browser files were not repeated after the merge.

### Items first in lists and search · December 31, 2026

RAT-36. The phone's search, collections, Options sheet and growing lists, place filters that
include nested places, grouped order in the API, and bigger photos and place labels at every
width. No migration. All runs used synthetic data, disposable PostgreSQL 17 databases and
Chromium on Windows.

- API suite: **566 passed**. `tests/test_list_browsing.py` covers nested places, group
  order, places with one name, the rejected combinations and unchanged older answers.
- `npm run lint` and `npm run build` passed. `npm test`: 82 passed, and the known symlink
  case failed.
- `tests/item-lists.browser.mjs` (**28 passed**) covers the chips, the sheet and its Back,
  growing lists, failed reads, a list that changes meanwhile, old addresses and Back from
  far down. After review it also covers a slow or failed start of a selection, headings
  while their counts are slow or fail, checks of a list that changed on another device,
  keyboard focus in light and dark, and turning the phone.
- At 412x915 the first item starts at 202px and seven whole rows show. Grouped comics show
  six or seven with three or more issues in each series, and four, with the title of the
  fifth, when every series has one issue.
- Reading a whole loaded list again, on loopback: 2,000 items took 0.6–0.7 seconds in 21
  reads (1.5 MB), and 5,000 took 1.6 seconds in 52 reads (3.9 MB). At a quarter of the
  processor's speed that was 0.8 and 2.2 seconds, and 1.1 and 3.6 when an item had been
  added. The reader's row stayed where it was. The reads follow each other, so a slow
  connection adds its delay to each one.
- 5,200 items in 445 nested places: 17 list and heading reads took 13–55 ms at the median
  and at most 70 ms at the 95th percentile, over 25 reads each. No index was added.
- Chromium at a quarter of its speed scrolled through 5,000 items without a gap or
  duplicate in 54 seconds. Back returned to the same row in under 5 seconds. Longer lists
  were not tried; search or a collection shortens them.
- Passed with no failures: after-save 56, app-frame 51, appearance 18, browse-sort 3,
  bulk-move 16, checklist-intake 4, collection-management 9, first-run 27, groups 3,
  import 21, item-edit 88, item-intake 135, item-intake-drafts 86, item-intake-fields 43,
  item-page 17, location-audit 25, location-browse 14, look 3, screen-history 38,
  storage-mapping 4. After the review fixes all of these passed again except
  the three item-intake files, which did not run again; app-frame and appearance passed
  five times each on fresh databases.
- The eight files that fail on the base still fail, in the same cases. Two inventory cases,
  a kept phone edit draft and a renamed matched edition, fail now and then on both.

Not run: `theme-transfer`, the Linux install browser file, the Linux container web checks,
an emulator, a physical phone, iOS and WebKit.

#### Together with Home on phones · December 31, 2026

RAT-35 and RAT-46 were merged in, after a last review fix: a failed refresh keeps the group
headings and collection counts, and what follows reads them again from the first one. No API
change since the counts above; the suite ran again: **566 passed**.

- Every browser file ran on a fresh database. No failures: home 19, home-lists 5, item-lists 33,
  after-save 56, app-frame 51, appearance 18, barcode 26 (with `tests/browser_server.py`),
  browse-sort 3, bulk-move 16, checklist-intake 4, collection-management 11, first-run 27,
  groups 3, import 21, item-edit 88, item-intake 135, item-intake-drafts 86,
  item-intake-fields 43, item-page 25, location-audit 25, location-browse 14, look 3,
  screen-history 38 and storage-mapping 4.
- `tests/home-lists.browser.mjs` covers the paths between Home and the lists: search, order, place
  and Options count from every way in, Back with position and focus, which screen reads what and
  how often, saves and moves showing on both, and the full-width item page and Add an item. It
  passed 12 repeats beside other suites.
- It found two differences between the parts, now fixed. A collection opened from Home kept an
  earlier search and place, so the list held fewer items than its row on Home said. A chip
  pressed after See all changed the order.
- Failing on the merged build and on the feature branch in the same cases: inventory,
  collection-authoring 4, collection-copy 4, collection-export 3, custom-browsing 2, movies 1,
  operations 1 and theme-transfer 1. Inventory fails 24 or 25: a matched edition and a kept phone
  edit draft fail now and then on both. Its owner login case never passed on an empty collection
  here, because there is no toolbar to use; it now has an item with a photo and passed 9 of 9.

Afterwards Home and the lists were matched in three details: photos and names of new arrivals each
start on one line, the accent line of dark themes is below the search field on lists too, and
cards on Home say No place yet. On fresh databases: home 20, home-lists 6, item-lists 33, look 3,
app-frame 51 and location-browse 14, no failures at the end.

- One Home test, turning the phone while sign-in loads, first failed once beside other suites. It
  holds the sign-in page back, and its press on Sign out could wait for that same page. With an
  immediate answer to sign-out the old test failed 5 of 24 runs and the corrected one none of 24.
  The app did not change for it.

Not run: the Linux install browser file, an emulator, a physical phone, iOS and WebKit.
