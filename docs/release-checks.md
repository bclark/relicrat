# Recurring release checks

This page says which upgrade, restore and backup-alert checks run, when, who
owns them and where the result goes. It also holds the disposable rehearsal
plan. Nothing here has been run as a rehearsal: the plan is not evidence.

Targets live in the [backup policy](backup-policy.md) and are not repeated
here. If this page and the policy disagree, the policy wins.

## Evidence labels

Every recorded result carries exactly one label. A result never moves to a
newer release because the code "did not change much".

| Label | Means | Does not prove |
| --- | --- | --- |
| **Historical** | A dated result for the SHA it names. All results now in [release readiness](release-readiness.md), [replacement recovery](replacement-recovery.md), [operating reliability](operating-reliability.md) and the [harness guide](harness.md) are historical. | Anything about a later SHA or a later archive |
| **Candidate** | A result from disposable systems and synthetic data for the exact release candidate. It becomes historical when the candidate changes or the next one is named. | That the live installation was upgraded, backed up or is alerting |
| **Live** | A read-only observation of the real installation, such as the age of its newest verified off-site point. | That a candidate installs, upgrades or restores |

## Every release candidate

The candidate is the head commit of the release pull request. Any new commit
makes a new candidate, and these checks start again.

| Check | How it runs | Owner |
| --- | --- | --- |
| Clean install | CI job `Private Linux Compose install` | CI runs it; operator records it |
| Populated upgrade from v0.1.0 | CI job `Private Linux Compose install (v0.1.0 upgrade)` | CI runs it; operator records it |
| API, migrations, missed-backup logic and backup script | CI job `API and migrations`, which runs `scripts/test-api.sh`, `scripts/test_operations.py` and `scripts/test_backup.py` | CI runs it; operator records it |
| Web, import, groups, item editing and photo persistence regressions | CI jobs `Web build and tests` and `CSV import browser regression` | CI runs it; operator records it |
| Recovery tool tests | The commands below. CI runs only the backup script tests. | Operator |
| Rehearsal currency | Confirm that the last restore and alert rehearsals are inside their cadence and that nothing in the "Also after" column below has changed since | Operator |
| Live backup age | Read the newest verified off-site receipt. Do not start a backup for this check. | Operator |
| Release decision, including every exception | Review the completed record | Owner |

The CI jobs are defined in
[`pr-checks.yml`](../.github/workflows/pr-checks.yml). Reuse their results;
do not rebuild the same journeys by hand. The
[install guide](linux-compose-install.md#release-regression-checks) describes
what the two install jobs cover. Both take a backup, but neither restores one,
so a green run is upgrade evidence and not recovery evidence.

The `CSV import browser regression` job runs desktop/mobile import, location
browsing and bulk-move journeys, plus the read-only MCP smoke check. It also
runs `groups.browser.mjs` and `item-edit.browser.mjs`, and runs
`browser-api-smoke.mjs` as seed, API container recreation with volumes retained,
then verify. The smoke check compares the retained copy, storage history and
exact photo bytes through the production Next.js/API routes; it does not prove
backup/restore. Each of these three added suites starts with fresh disposable
PostgreSQL/media, so fixed fixtures, exact counts and pagination cannot be
contaminated by another file. The built web app and API image are reused.

Run the recovery tool tests on Linux with Python 3.11 or later and OpenSSL.
They use generated data and need no Docker engine:

```sh
for name in backup nas_capture recovery_capsule rehearse_recovery configure_owner; do
  python3 "scripts/test_$name.py" || exit 1
done
```

### Tie the result to the exact SHA

The workflow runs only on pull requests into `main` or `develop`. It checks out
GitHub's temporary merge of the pull request into its base, not the head commit
itself, and it does not run again on the merged commit or on a tag.

1. Record the pull request head SHA, the base SHA and the tested merge SHA. The
   merge SHA is in the checkout step of each job log.
2. While the pull request is open, run `git fetch origin refs/pull/NUMBER/merge`.
   Confirm that `git rev-parse FETCH_HEAD` is the tested merge SHA, then record
   `git rev-parse 'FETCH_HEAD^{tree}'`.
3. After the merge, record the release SHA and `git rev-parse 'RELEASE_SHA^{tree}'`.
   Equal trees mean the tested files are the released files. If they differ,
   the CI result does not cover the release. Do not tag it until the
   difference has been tested through a pull request.

The first-release instruction in [release readiness](release-readiness.md#v010-release-scope)
also asks for an install smoke test on the exact release SHA before tagging.
Matching trees do not replace that instruction.

## Recurring checks

| Check | Cadence | Also after | Owner |
| --- | --- | --- | --- |
| [Restore rehearsal](#rehearsal-a-restore-an-independent-encrypted-backup) | The recovery rehearsal cadence in the [policy](backup-policy.md) | A change to the backup format or recovery tools | Operator runs it; owner signs in and accepts the result |
| [Alert rehearsal](#rehearsal-b-missed-backup-alert-and-recovery-notice) | With each restore rehearsal (**proposed**; the policy requires a delivery test but sets no repeat interval) | A change to the watcher, its host, its schedule or the notifier | Operator runs it; owner confirms receipt |
| Capacity review | The capacity cadence in the [policy](backup-policy.md) | A large import | Operator |

An overdue rehearsal is an exception the owner must accept in writing before a
release. It is never recorded as a pass. The daily backup and the watcher's own
schedule are live operation, not release checks; see
[operating reliability](operating-reliability.md).

## Record the result

Add a dated entry to [release readiness](release-readiness.md). Keep earlier
entries as they are. This repository is public: put host names, engine IDs,
paths, archive names, receipts and notification details in the operator's
private runbook, and record only that they are there.

```text
Check:            clean install | upgrade | recovery tools | restore | alert | live backup age
Label:            historical | candidate | live
Date and role:
Exact SHA:        full 40 characters
CI identity:      head SHA, base SHA, tested merge SHA, tree, run link
Archived release: full SHA inside the restored backup (restore only)
Backup age:       check time minus capture time, with both UTC times
Recovery time:    start, end, elapsed (restore only)
Result:           pass | fail | not run
Exceptions:       what was skipped or missed, why, who accepted it, when it expires
Private receipt:  recorded in runbook: yes | no
```

Measure backup age from **capture**: `captured_at_utc` in the off-site receipt,
or `created_at` in the backup's `manifest.json`. The operations view counts from
`completed_at_utc`, when verification finished, so its age reads too low for
this record.

Every backup age must say what it describes. The age of a synthetic archive
says nothing about the live backup.

## Rules for both rehearsals

- Use synthetic records, a throwaway owner password and a throwaway recovery
  key pair. Never use the live key, archives, receipts or collection.
- Use disposable machines that hold nothing else. Never host them on the NAS or
  the live worker. Never run a Docker prune.
- **Never use `worker-ssh` or any NAS path in a rehearsal.**
  `scripts/worker-ssh.sh` and `scripts/worker-ssh.py` always connect to the real
  worker. Also keep out `scripts/test-api-remote.py`, `scripts/private-preview.py`,
  `scripts/provision-worker.py`, `scripts/nas-capture.py` and every
  `scripts/operations.py` mode except `watch-offsite`.
- Run only the commands on this page and the exact linked sections it names.
  Other parts of the linked guides describe the live system.
- Move files only between machines created for the rehearsal and its independent
  storage. Type each address from the rehearsal record and verify the host key
  recorded at creation. Do not use saved SSH aliases.
- The owner approves the date and scope first. Approval to rehearse is not
  approval to deploy, promote a restore, prune backups or change a destination.
- Stop at the first failed step. Do not edit an expected hash, loosen a check or
  retry over a partial result to get a pass.

## Rehearsal A: restore an independent encrypted backup

**Question answered:** can this release be recovered on another machine from a
backup kept away from its source, within the policy's recovery target?

Two passes are needed. `scripts/rehearse-recovery.py` proves the data and the
sign-in boundary, then deletes what it restored. A second, retained restore
lets the owner open the recovered collection.

### A0. Tie every command to one disposable engine

A name does not uniquely identify an engine; always check the recorded engine ID.
Apply this section to the source host and to both recovery hosts.

1. When creating each host, use its own console to read the engine ID with
   `docker --host unix:///var/run/docker.sock info --format '{{.ID}}'`. Save it
   in the rehearsal record, away from the host. Confirm that it differs from the
   live worker's ID already in the runbook. Do not query the live worker.
2. Work in one root `bash` shell on the host itself, never through a remote
   Docker context. Type the expected ID and the live addresses from the records;
   do not read them from the host being checked.

```bash
set -euo pipefail
shopt -s inherit_errexit
umask 077
unset DOCKER_HOST DOCKER_CONTEXT COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES
docker() { command docker --host unix:///var/run/docker.sock "$@"; }
stop() { echo "STOP: $*" >&2; exit 1; }
EXPECTED_ENGINE_ID='ID_FROM_THE_REHEARSAL_RECORD'
# Numeric worker and NAS addresses from the runbook, separated by spaces.
LIVE_ADDRESSES='REPLACE_WITH_NUMERIC_ADDRESSES'

check_engine() {
  local actual
  actual="$(docker info --format '{{.ID}}')" || stop 'cannot read the engine ID'
  [ -n "$actual" ] || stop 'the engine ID is empty'
  [ "$actual" = "$EXPECTED_ENGINE_ID" ] || stop 'not the recorded disposable engine'
}
check_empty() {
  local images containers volumes
  images="$(docker image ls -aq)" || stop 'cannot list images'
  containers="$(docker ps -aq)" || stop 'cannot list containers'
  volumes="$(docker volume ls -q)" || stop 'cannot list volumes'
  [ -z "$images$containers$volumes" ] || stop 'the engine is not empty'
}
check_isolated() {
  local family routes entries entry address answer status
  # Prove that route lookup works before trusting a lookup that finds nothing.
  answer="$(LC_ALL=C ip -4 route get 127.0.0.1 2>&1)" || stop 'ip route get does not work'
  [[ "$answer" == *' dev lo '* ]] || stop 'unexpected loopback route'
  for family in -4 -6; do
    routes="$(LC_ALL=C ip "$family" route show default 2>&1)" || stop 'cannot list default routes'
    [ -z "$routes" ] || stop "default route or unexpected output: $routes"
  done
  # Accept only literal addresses, then label each with its ip option.
  entries="$(python3 - "$LIVE_ADDRESSES" <<'PY'
import ipaddress, sys
values = sys.argv[1].split()
if not values:
    sys.exit('No live addresses were given')
for value in values:
    address = ipaddress.ip_address(value)
    if (address.is_unspecified or address.is_loopback or address.is_link_local
            or address.is_multicast or getattr(address, 'ipv4_mapped', None)):
        sys.exit('Not a usable live address: ' + value)
    print(f'-{address.version}={address}')
PY
)" || stop 'the live address list is empty or invalid'
  [ -n "$entries" ] || stop 'the live address list is empty'
  for entry in $entries; do
    family="${entry%%=*}"
    address="${entry#*=}"
    status=0
    answer="$(LC_ALL=C ip "$family" route get "$address" 2>&1)" || status=$?
    [ "$status" -ne 0 ] || stop "a live system has a route: $address"
    [ "$status" -eq 2 ] || stop "route lookup failed for $address: $answer"
    [ "$answer" = 'RTNETLINK answers: Network is unreachable' ] ||
      stop "unexpected route lookup result for $address: $answer"
  done
}
A0_READY=$$
```

The `docker` function pins every later `docker` and `docker compose` command in
that shell, including those in the install guide. `backup.py` and
`rehearse-recovery.py` pin the same socket themselves.

Save each `bash` block in this rehearsal to its own file and load it with
`source FILE`. Do not paste blocks: if a check closes the shell partway through
a paste, the remaining lines could run in the outer shell without these guards.
Every later block refuses to start unless this one was loaded in the same shell.
A closed shell is a stop, not a prompt to retry. Find the cause, then load this
block again before anything else.

`check_isolated` accepts one result as "no route": exit status 2 with the exact
text `RTNETLINK answers: Network is unreachable`, as printed by iproute2 on
Ubuntu 24.04. Any other error stops, including different wording from another
distribution. `ip route get` only consults the routing table; it sends nothing
to the live system. Also read `ip route show table all` and `ip -6 route show table all`.
Any mismatch, unexpected route or doubt means stop.

### A1. Prepare the synthetic backup

1. Create a disposable source host with any name except `relicrat-worker`.
   Complete A0, then run `check_engine` and `check_empty`. This host needs
   internet access to build, so the network it is created on must block the live
   worker and the NAS. Confirm that from the network configuration, not by
   contacting them.
2. In the A0 shell, install the exact candidate using only the
   [install section](linux-compose-install.md#install) of the Linux guide. Then
   remove the default routes and run `check_isolated`.
3. Add at least two copies, each with a different photo, and a box inside
   another location. Move one copy twice and edit one detail. Record a private
   fixture list: copy IDs, photo SHA-256 values, full location paths, the order
   of the moves and the detail edit.
4. On a separate disposable authentication machine, create a throwaway key pair
   with the `openssl req` command under
   [key custody](off-host-backup.md#key-custody). Only that command applies.
   Copy the certificate, never the key, to the source host.
5. Capture, package and encrypt on the source host, from the candidate checkout
   and in the shell used for the install. The sequence is untested.

```bash
[ "${A0_READY:-}" = "$$" ] || { echo 'STOP: load the A0 block first' >&2; exit 1; }
CAPSULE=/private/rehearsal/capsule
SOURCE_ENGINE_NAME='NAME_FROM_THE_REHEARSAL_RECORD'
EXACT_SHA='FULL_CANDIDATE_SHA'
check_engine
check_isolated
[[ "$EXACT_SHA" =~ ^[0-9a-f]{40}$ ]] || stop 'EXACT_SHA is not a full commit SHA'
head="$(git rev-parse HEAD)" || stop 'cannot read the checkout commit'
[ "$head" = "$EXACT_SHA" ] || stop 'the checkout is not the candidate'
mkdir -m 700 "$CAPSULE" || stop 'the capsule directory is not new'
python3 scripts/backup.py create --engine "$SOURCE_ENGINE_NAME" \
  --compose compose.linux.yaml --project relicrat --offline-confirmed \
  "$CAPSULE/backup"

image_of() {
  local container image
  container="$(docker compose -p relicrat -f compose.linux.yaml ps -q "$1")" ||
    stop "cannot find the $1 container"
  [ -n "$container" ] || stop "the $1 container is not running"
  image="$(docker inspect --format '{{.Image}}' "$container")" || stop "cannot inspect $1"
  [[ "$image" =~ ^sha256:[0-9a-f]{64}$ ]] || stop "unexpected $1 image ID"
  echo "$image"
}
api="$(image_of api)" || exit 1
db="$(image_of db)" || exit 1
web="$(image_of web)" || exit 1
docker image save --output "$CAPSULE/images.tar" "$api" "$db" "$web"
gzip "$CAPSULE/images.tar"
git archive --format=tar --output="$CAPSULE/source.tar" "$EXACT_SHA"

python3 - "$CAPSULE" "$EXACT_SHA" "$api" "$db" "$web" <<'PY'
import hashlib, json, sys
from pathlib import Path
root, commit, api, db, web = Path(sys.argv[1]), *sys.argv[2:]
(root / 'image-ids.json').write_text(json.dumps({'api': api, 'db': db, 'web': web}))
files = {}
for path in sorted(p for p in root.rglob('*') if p.is_file()):
    with path.open('rb') as stream:
        files[path.relative_to(root).as_posix()] = hashlib.file_digest(stream, 'sha256').hexdigest()
assert len(files) == 7, 'Unexpected capsule files'
(root / 'capsule.json').write_text(json.dumps({
    'format': 1, 'source_commit': commit,
    'owner_credentials_included': False, 'files': files}, indent=2))
PY

ARCHIVE=/private/rehearsal/archive.tar.cms
for path in "$ARCHIVE" "$ARCHIVE.partial"; do
  if [ -e "$path" ] || [ -L "$path" ]; then stop "already exists: $path"; fi
done
tar -cf - -C "$CAPSULE" . | openssl cms -encrypt -binary -aes-256-gcm \
  -stream -outform DER -out "$ARCHIVE.partial" /private/rehearsal/recipient-cert.pem ||
  stop 'encryption failed; the partial file is not a backup'
# A hard link fails if the final name exists, even if it appeared just now.
ln -T "$ARCHIVE.partial" "$ARCHIVE" || stop 'the final archive name is taken'
rm "$ARCHIVE.partial"
sha256sum "$ARCHIVE" "$CAPSULE/source.tar"
```

6. Record both SHA-256 values in a trusted receipt kept apart from the archive.
   Copy only the encrypted archive to storage that is not the source host, a
   recovery host, the NAS or the live off-site destination. Shut the source host
   down before restoring.

### A2. Retrieve and authenticate

Note the UTC start time once the recovery hosts, archive and key are available.
The clock runs through A4, so it includes A3; record the A3 duration too.
Record retrieval time separately, as the policy asks. Copy the archive back
from the independent storage to the disposable authentication machine, even if a
nearer copy exists, then run:

```sh
python3 scripts/recovery-capsule.py \
  --archive /private/retrieved/archive.tar.cms \
  --cert /private/keys/recipient-cert.pem --key /private/keys/recipient-key.pem \
  --destination /private/authenticated \
  --source-commit EXACT_SHA --sha256 ARCHIVE_SHA256 \
  --source-sha256 SOURCE_TAR_SHA256
```

The script treats both hash options as optional. This rehearsal requires them.
It authenticates the envelope before extraction, then checks the members,
hashes, source and saved image identities. The verified capsule is at
`/private/authenticated/capsule`. Transfer only that directory to each recovery
host. The key stays on the authentication machine.

### A3. Verify the data on an empty host

Create a fresh recovery host with any name except `relicrat-worker`. Complete
A0. From a copy of the exact candidate source on that host, run:

```bash
[ "${A0_READY:-}" = "$$" ] || { echo 'STOP: load the A0 block first' >&2; exit 1; }
check_engine
check_empty
check_isolated
python3 scripts/rehearse-recovery.py \
  --expected-engine "$EXPECTED_ENGINE_ID" \
  --capsule /private/rehearsal/capsule --destination /private/rehearsal/a3 \
  --source-commit EXACT_SHA --source-sha256 SOURCE_TAR_SHA256 \
  --start-private-app
```

It needs root because it restarts Docker on that host. It repeats the ID and
empty-store checks, and refuses an engine named `relicrat-worker` or a default
network route.

| Required proof | Where it comes from |
| --- | --- |
| Inventory IDs, locations and history | Fingerprints of every row in every public table match the backup (`offline_rows_migration_media_verified`) |
| Photo bytes | Size and SHA-256 of every media file match the backup (same field) |
| Expected coverage | `verified_record_counts` and `verified_media_files` match the A1 fixture list |
| Owner sign-in | `private_application_checks`: sign-in 200, signed-in inventory 200, guest inventory 401 |
| Cleanup | `status` is `verified-and-cleaned` |

Copy the private `receipt.json` off the host before discarding it.

### A4. Open the recovered collection

For a backup from the current release, use a second fresh recovery host with a
name different from `relicrat-worker`.
Record its intended engine name as well as its independent engine ID. Pass that
name explicitly to the archived `scripts/backup.py restore` command. The name
guard supplements the A0 engine ID and isolation checks; keep all of them.

Recovery runs the `backup.py` archived inside the backup. This sequence requires
a backup from a release with restore's `--engine` option. For an older backup,
create a separate replacement host named `relicrat-worker`, verify its independent
engine ID and isolation through A0, and record that older-release exception.
Replace only step 1's distinct-name guard with:

```bash
[ "$RESTORE_ENGINE_NAME" = relicrat-worker ] || stop 'older archived restore requires relicrat-worker'
```

Replace only step 2's `python3 ... backup.py restore --engine ...` command with:

```bash
python3 "$RUN/source/scripts/backup.py" restore "$CAPSULE/backup" "$RUN/restored"
```

All A0 engine-ID, isolation, pinned-socket, empty-store and cleanup guards still
apply. Never rename the live host, substitute a newer script or edit an
authenticated capsule.

This sequence is **untested**. No script performs it. Record the commands
actually used in the runbook.

1. Complete A0 in a new root shell. Before changing anything, run every check,
   then load and compare the saved images:

```bash
[ "${A0_READY:-}" = "$$" ] || { echo 'STOP: load the A0 block first' >&2; exit 1; }
check_engine
check_empty
check_isolated
RUN=/private/rehearsal
CAPSULE="$RUN/capsule"
RESTORE_ENGINE_NAME='NAME_FROM_THE_REHEARSAL_RECORD'
[ -n "$RESTORE_ENGINE_NAME" ] && [ "$RESTORE_ENGINE_NAME" != relicrat-worker ] || stop 'use a distinct recovery engine name'
field() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$1" "$2"; }
docker image load --input "$CAPSULE/images.tar.gz"
for service in api db web; do
  expected="$(field "$CAPSULE/image-ids.json" "$service")" || stop 'cannot read image IDs'
  [[ "$expected" =~ ^sha256:[0-9a-f]{64}$ ]] || stop "unexpected $service image ID"
  actual="$(docker image inspect --format '{{.Id}}' "$expected")" || stop "missing $service image"
  [ "$actual" = "$expected" ] || stop "$service image differs"
done
WEB_IMAGE="$(field "$CAPSULE/image-ids.json" web)"
export WEB_IMAGE
```

2. Restore with the archived source. Check the engine again immediately before:

```bash
[ "${A0_READY:-}" = "$$" ] || { echo 'STOP: load the A0 block first' >&2; exit 1; }
mkdir -m 700 "$RUN/source"
tar -xf "$CAPSULE/source.tar" -C "$RUN/source"
check_engine
check_isolated
python3 "$RUN/source/scripts/backup.py" restore --engine "$RESTORE_ENGINE_NAME" "$CAPSULE/backup" "$RUN/restored"
restore_status="$(field "$RUN/restored/restore.json" status)" || stop 'cannot read the receipt'
[ "$restore_status" = verified ] || stop 'the restore is not verified'
PROJECT="$(field "$RUN/restored/restore.json" project)" || stop 'cannot read the project'
[[ "$PROJECT" =~ ^relicrat-restore-[0-9a-f]{16}$ ]] || stop 'unexpected restore project'
```

3. Create a throwaway owner configuration at the prompts:

```bash
[ "${A0_READY:-}" = "$$" ] || { echo 'STOP: load the A0 block first' >&2; exit 1; }
python3 "$RUN/source/scripts/configure-owner.py" --origin http://127.0.0.1:3000 \
  --allow-loopback-http --output "$RUN/owner.env"
```

The restored `compose.json` has no web service or owner settings. Save this
override as `/private/rehearsal/override.yaml`. It publishes no ports:

```yaml
services:
  api:
    environment:
      RELICRAT_OWNER_PASSWORD_HASH: ${RELICRAT_OWNER_PASSWORD_HASH:?}
      RELICRAT_SESSION_SECRET: ${RELICRAT_SESSION_SECRET:?}
    healthcheck:
      test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3).close()"]
      interval: 3s
      timeout: 5s
      retries: 20
  web:
    image: ${WEB_IMAGE:?}
    environment:
      RELICRAT_API_URL: http://api:8000
      RELICRAT_WEB_ORIGIN: ${RELICRAT_WEB_ORIGIN:?}
      RELICRAT_ALLOW_LOOPBACK_HTTP: ${RELICRAT_ALLOW_LOOPBACK_HTTP:?}
      NEXT_TELEMETRY_DISABLED: '1'
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"]
      interval: 3s
      timeout: 5s
      retries: 20
```

4. Restore leaves the API and web stopped. Start them with the exact restored
   project and files. `--wait` fails unless all three services become healthy.
   Do not open the relay until this block succeeds:

```bash
[ "${A0_READY:-}" = "$$" ] || { echo 'STOP: load the A0 block first' >&2; exit 1; }
restored() {
  docker compose --env-file "$RUN/owner.env" -p "$PROJECT" \
    -f "$RUN/restored/compose.json" -f "$RUN/override.yaml" "$@"
}
check_engine
restored up -d --no-build --pull never --wait --wait-timeout 120 db api web
for service in db api web; do
  container="$(restored ps -q "$service")" || stop "cannot find $service"
  [ -n "$container" ] || stop "$service is not running"
  state="$(docker inspect --format '{{.State.Health.Status}} {{len .HostConfig.PortBindings}}' "$container")" ||
    stop "cannot inspect $service"
  [ "$state" = 'healthy 0' ] || stop "$service is unhealthy or publishes a port: $state"
done
```

5. Open the loopback relay on this host, confirm that a guest is refused, and
   leave the relay running:

```bash
[ "${A0_READY:-}" = "$$" ] || { echo 'STOP: load the A0 block first' >&2; exit 1; }
check_engine
listening="$(ss -Hltn 'sport = :3000')" || stop 'cannot check port 3000'
[ -z "$listening" ] || stop 'port 3000 is already in use'
web_container="$(restored ps -q web)" || stop 'cannot find web'
[ -n "$web_container" ] || stop 'web is not running'
web_ip="$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$web_container")" ||
  stop 'cannot inspect web'
[[ "$web_ip" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || stop 'unexpected web address'
socat TCP4-LISTEN:3000,bind=127.0.0.1,reuseaddr,fork "TCP4:$web_ip:3000" &
relay_pid=$!
sleep 1
kill -0 "$relay_pid" || stop 'the relay did not stay running'
guest="$(curl -sS --max-time 10 --noproxy '*' -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/v1/inventory)" ||
  stop 'the guest check failed'
[ "$guest" = 401 ] || stop "a guest received HTTP $guest"
```

6. The owner signs in, finds a fixture copy in its box and opens its photo.
   For a browser on another machine, tunnel only to this disposable host's
   recorded address. Record the UTC end time; the recovery clock stops here.
7. Check every fixture copy's ID, location path, moves and detail edit against
   the A1 list. Download each photo and compare its SHA-256.

### A5. Finish

A pass needs every check in A2 to A4 and an elapsed time inside the policy
target. Save the record first. Then, in the A4 shell, recheck the engine and
remove only the restored project:

```bash
[ "${A0_READY:-}" = "$$" ] || { echo 'STOP: load the A0 block first' >&2; exit 1; }
check_engine
check_isolated
[[ "$PROJECT" =~ ^relicrat-restore-[0-9a-f]{16}$ ]] || stop 'unexpected restore project'
kill "$relay_pid" || stop 'the relay is not running; find out why before cleanup'
restored down --volumes
label="label=com.docker.compose.project=$PROJECT"
containers="$(docker ps -aq --filter "$label")" || stop 'cannot list leftover containers'
volumes="$(docker volume ls -q --filter "$label")" || stop 'cannot list leftover volumes'
networks="$(docker network ls -q --filter "$label")" || stop 'cannot list leftover networks'
[ -z "$containers$volumes$networks" ] || stop 'restored resources remain'
```

If the ID check fails, remove nothing and escalate. Finally, delete the
machines, synthetic archive and throwaway keys created for this rehearsal, each
matched to its creation record rather than its name.

### Stop and failure criteria

| Condition | Action |
| --- | --- |
| Engine ID differs from its record or is in doubt, a live system has a route, or real data or a live key is found | **Stop at once.** Change nothing further and escalate as urgent. |
| Checksum, authentication, member, source or image mismatch | **Stop.** Fail. Keep the archive and partial output private; do not extract or reuse them. |
| Row, migration, media, count or fixture mismatch | **Stop.** Fail. Leave the restored project offline for inspection. |
| Sign-in fails, or a guest can read inventory | **Stop.** Fail. Shut the restored app down. |
| Not enough space, or the host is not empty | **Stop.** Not run. Prepare a new host; do not delete data to make room. |
| Recovery target passed | Fail for recovery time, even if the data is correct. Continue only to diagnose. |
| A3 passes but A4 is not run | Record A3 as a pass and A4 as not run. The recovery target is unproven. |

## Rehearsal B: missed-backup alert and recovery notice

**Question answered:** does the owner receive one notice when an off-site backup
is missed, one when it becomes critical and one when it recovers?

`scripts/operations.py watch-offsite` has no test mode or clock option. The
rehearsal controls the state through the timestamps in a synthetic receipt. The
notice contains only `check` and `state`, so a rehearsal notice looks exactly
like a real one. Tell the owner the time window in advance.

### B1. Prepare

1. Confirm the live watcher is healthy and has no open incident. If it has one,
   deal with that first.
2. Use a disposable Linux host for the isolated pass. The delivery pass is the
   one exception to the disposable-machine rule: it runs on the existing watcher
   host, because that is where the owner's notifier works. It needs the owner's
   approval for that host. If the watcher runs on the NAS or the live worker, do
   not run the delivery pass; record it as not run and ask the owner.
3. For each pass, create a new private directory (mode 0700) for the rehearsal's
   own config, receipt and state file. Never point the live watcher at a
   synthetic receipt, and never reuse its state file.
4. Write a new config, mode 0600, using only the JSON shape in the
   [backup policy](backup-policy.md#alerts). Do not copy the live config. Point
   `offsite_receipt` at the synthetic receipt. Set `notify_command` to the
   isolated receiver, or to the owner's existing notifier for the delivery pass.
   No other setting is needed.
5. Write the receipt below with mode 0600. Its capture time must not be later
   than its completion time, and neither may be in the future.

```json
{
  "status": "verified-offsite-parts",
  "source_commit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "captured_at_utc": "REPLACE_WITH_UTC_TIME+00:00",
  "completed_at_utc": "REPLACE_WITH_UTC_TIME+00:00",
  "all_downloaded_parts_verified": true,
  "downloaded_manifest_verified": true,
  "full_archive_sha256_verified": true,
  "owner_only_metadata_verified": true,
  "cms_authenticated_decryption_verified": true
}
```

### B2. Run

Run the sequence twice. The isolated pass uses a receiver that appends stdin to a
private file. If it passes, start the delivery pass with a new state file and the
owner's existing notifier, without changing its destination, and skip step 4. Start between 05:00 and
22:00 in the configured timezone, and avoid a daylight-saving change, so the
capture ages below give the listed states.

After each receipt change, run:

```sh
python3 scripts/operations.py watch-offsite \
  --config /private/rehearsal/watch.json --output /private/rehearsal/watch-state.json
```

| Step | Receipt or config | Expected |
| --- | --- | --- |
| 1 | Captured 1 hour ago | Exit 0, no notice, no state file |
| 2 | Captured 25 hours ago | One `missed` notice |
| 3 | Unchanged; run again | No second notice |
| 4 (isolated pass only) | Captured 27 hours ago; notifier replaced by a command that fails | Nonzero exit, no notice, state file still `missed` |
| 5 | Captured 27 hours ago; working notifier in place | One `critical` notice |
| 6 | Captured 1 hour ago | One `recovered` notice |
| 7 | Unchanged; run again | No second notice |

For the owner's notifier, record the UTC send time and the time the owner
reports seeing each of the three notices. The delay must fit the window between
the policy's alert start and its delivery deadline. A zero exit shows that the
endpoint accepted the notice, not that the owner saw it.

### B3. Finish

Confirm the live watcher's config and schedule are unchanged and that its state
file was not written by the rehearsal. Then remove only the rehearsal
directories. Record separately, as **live** evidence,
that the live watcher is scheduled as the policy requires. This rehearsal does
not test that schedule.

### Stop and failure criteria

| Condition | Action |
| --- | --- |
| The live receipt, config or state file was used | **Stop at once** and escalate as urgent. Real alerts may be hidden. |
| A real backup incident starts | **Stop.** Handle it first. Tell the owner which notices were synthetic. |
| A `missing` notice appears | **Stop.** The synthetic receipt is absent or invalid. Correct it and restart with a new state file. |
| A notice is wrong, repeated or absent | **Stop.** Fail. |
| The owner does not receive a notice in the window | **Stop.** Fail, even if the command exited 0. |

## Escalation

1. The operator stops, keeps the evidence private and tells the owner directly.
   After a failed alert rehearsal, do not rely on the alert channel for this.
2. Urgent conditions, and any authentication or checksum failure, are reported
   immediately. Other failures are reported the same day.
3. The release waits. Only the owner may accept an exception, with a reason and
   an expiry date. Wrong or missing data, failed authentication, guest access
   and contact with a live system cannot be accepted as exceptions.
4. While alerts are unproven, the operator checks the live off-site backup age
   by hand every day.
5. After a fix, repeat the whole rehearsal on fresh disposable systems. Record a
   new result and keep the failed one.

## Known gaps

These limits were found by reading the current scripts and workflow. They need
separate changes; this page does not work around them.

- Older backups retain their archived `backup.py restore` engine-name limit;
  see [A4](#a4-open-the-recovered-collection) for the isolated-host procedure.
  Current restore accepts an explicit `--engine`, but A4 remains untested.
  `rehearse-recovery.py` calls restore directly, so A3 does not test this CLI guard.
- `worker-ssh.py` has a fixed live destination, so the transfer in the
  [off-host backup](off-host-backup.md) guide cannot be used in a rehearsal.
- No script builds a capsule outside the private NAS setup, splits or rejoins
  off-site parts, or starts a restored app that is meant to be kept.
- `rehearse-recovery.py` checks that a signed-in inventory request succeeds. It
  does not open a copy, location, history or photo through the app.
- `infra/systemd/` has no service or timer for `watch-offsite`, so its schedule
  must be confirmed on each installation.
- The upgrade job starts from v0.1.0 only. Once a later release is published,
  upgrading from that release has no CI coverage.
