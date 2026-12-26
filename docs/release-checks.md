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
| API, migrations and missed-backup logic | CI job `API and migrations`, which runs `scripts/test-api.sh` and `scripts/test_operations.py` | CI runs it; operator records it |
| Web and import regressions | CI jobs `Web build and tests` and `CSV import browser regression` | CI runs it; operator records it |
| Recovery tool tests | The commands below. CI does not run them. | Operator |
| Rehearsal currency | Confirm that the last restore and alert rehearsals are inside their cadence and that nothing in the "Also after" column below has changed since | Operator |
| Live backup age | Read the newest verified off-site receipt. Do not start a backup for this check. | Operator |
| Release decision, including every exception | Review the completed record | Owner |

The CI jobs are defined in
[`pr-checks.yml`](../.github/workflows/pr-checks.yml). Reuse their results;
do not rebuild the same journeys by hand. The
[install guide](linux-compose-install.md#release-regression-checks) describes
what the two install jobs cover. Both take a backup, but neither restores one,
so a green run is upgrade evidence and not recovery evidence.

Run the recovery tool tests on Linux with Python 3.11 or later and OpenSSL.
They use generated data and need no Docker engine:

```sh
for name in backup nas_capture recovery_capsule rehearse_recovery configure_owner; do
  python3 -m unittest discover -s scripts -p "test_$name.py" || exit 1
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
- Use disposable machines that hold nothing else. Never run a Docker prune.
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

### A1. Prepare the synthetic backup

1. Install the exact candidate on a disposable source host with the
   [Linux install guide](linux-compose-install.md).
2. Add at least two copies, each with a different photo, and a box inside
   another location. Move one copy twice and edit one detail. Record a private
   fixture list: copy IDs, photo SHA-256 values, full location paths, the order
   of the moves and the detail edit.
3. Capture with `scripts/backup.py create`, giving the source engine's name
   with `--engine`. Without it, the command accepts only an engine named
   `relicrat-worker`.
4. Build and encrypt the capsule by following
   [off-host backup](off-host-backup.md#repeat-a-capture), using the throwaway
   certificate. Record the archive and `source.tar` SHA-256 values in a trusted
   receipt kept apart from the archive.
5. Store the encrypted archive on storage that is not the source host or either
   recovery host. Shut the source host down before restoring.

### A2. Retrieve and authenticate

Note the UTC start time once the recovery hosts, archive and key are available.
The clock runs through A4, so it includes A3; record the A3 duration too.
Record retrieval time separately, as the policy asks. Copy the archive back
from the independent storage, even if a nearer copy exists, then run:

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
`/private/authenticated/capsule`.

### A3. Verify the data on an empty host

Use a fresh host as described in
[replacement recovery](replacement-recovery.md#verify-an-independently-stored-backup)
and run `scripts/rehearse-recovery.py` with `--start-private-app`. It needs root
because it restarts Docker. It refuses an engine with the wrong ID, one named
`relicrat-worker`, any existing image, container or volume, or a default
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

The recovery clock stops at the end of step 5. Use a second fresh, isolated disposable
host. `scripts/backup.py restore` accepts only an engine named
`relicrat-worker` and has no option to change that, so this host must be given
that name when it is created. Confirm by engine ID that it is not the live
worker and that it cannot reach it. If either is uncertain, stop.

1. Transfer the verified capsule and load its images with
   `docker image load --input images.tar.gz`. Compare the IDs with
   `image-ids.json`.
2. Unpack the capsule's `source.tar` and use that copy of `scripts/backup.py
   restore` with a new destination. Require `verified` in `restore.json`.
3. Create a new password hash and session secret with
   `scripts/configure-owner.py`. The restored `compose.json` has no web service
   or owner settings. Add them in a private override that uses the captured web
   image and the environment names in [`compose.linux.yaml`](../compose.linux.yaml).
   Publish no ports. No script performs this step, and this sequence is
   untested; record the exact commands in the runbook.
4. Reach the app through the loopback relay in the
   [install guide](linux-compose-install.md#install), adapted to the restored
   project.
5. The owner signs in, finds a fixture copy in its box and opens its photo.
   Record the UTC end time.
6. Check every fixture copy's ID, location path, moves and detail edit against
   the A1 list. Download each photo and compare its SHA-256.

### A5. Finish

A pass needs every check in A2 to A4 and an elapsed time inside the policy
target. After the record is saved, remove only the disposable hosts, volumes
and keys created for this rehearsal.

### Stop and failure criteria

| Condition | Action |
| --- | --- |
| Engine identity in doubt, live system reachable, or real data or a live key found | **Stop at once.** Change nothing further and escalate as urgent. |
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
2. On the watcher host, create a new private directory (mode 0700) for the
   rehearsal's own config, receipt and state file. Never point the live watcher
   at a synthetic receipt, and never reuse its state file.
3. Copy the config shape from the [backup policy](backup-policy.md#alerts), with
   mode 0600. Point it at the synthetic receipt.
4. Write the receipt below with mode 0600. Its capture time must not be later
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

Run the sequence twice. First use an isolated receiver that appends stdin to a
private file. If that passes, start again with a new state file and the owner's
existing notifier, without changing its destination, and skip step 4. Start between 05:00 and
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

Confirm the live watcher's config, state file and schedule are unchanged, then
remove only the rehearsal directory. Record separately, as **live** evidence,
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

- `backup.py restore` accepts only an engine named `relicrat-worker`. This also
  affects a real recovery that follows
  [replacement recovery](replacement-recovery.md) on a host with another name.
- No script builds a capsule outside the private NAS setup, splits or rejoins
  off-site parts, or starts a restored app that is meant to be kept.
- `rehearse-recovery.py` checks that a signed-in inventory request succeeds. It
  does not open a copy, location, history or photo through the app.
- `infra/systemd/` has no service or timer for `watch-offsite`, so its schedule
  must be confirmed on each installation.
- The application-services probe in `operations.py collect` contains a Python
  syntax error. With `worker_ssh` configured, the worker checks report
  `unknown`, so they cannot currently serve as live evidence.
- The upgrade job starts from v0.1.0 only. Once a later release is published,
  upgrading from that release has no CI coverage.
