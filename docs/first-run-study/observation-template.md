# First-run observation template

Keep the filled sheet private. Do not commit it or paste it into Linear.

## Session record

- Date:
- Observer:
- Intended candidate SHA (before the session):
- Confirmed SHA after checkout (`git rev-parse HEAD`):
- SHA match? yes / no
- Host (Ubuntu, Docker, Compose, architecture):
- Desktop browser and version:
- Phone model, OS, browser and version:
- USB cable and `adb` present? yes / no
- Safari attempted? yes / no
- Real barcode scan attempted? yes / no
- Collector opened `docs/first-run-study`? yes / no
- Collector noticed a password was required? yes / no / not tested
- Collector signed in later with that password? yes / no / not tested
- Photographed copy title:
- Made-up place name used:

## How to mark a step

**Coverage**

- **Tested** — the collector actually tried this step
- **Not tested** — skipped, blocked earlier, or out of time. Never treat this as a pass

**What happened** — one or two factual sentences. Quote on-screen text when it matters.

**Outcome** (pick one)

- **Completed** — finished with no noticeable pause
- **Hesitation** — paused, retried, or looked lost, then finished without help
- **Needed help** — continued only after the observer unblocked them
- **Could not continue** — the required step did not finish

**Severity** (pick one)

- **None** — completed cleanly
- **Minor** — hesitation or extra retries; the collector recovered alone
- **Major** — needed help, or finished only after a long struggle that would stop an unassisted collector
- **Blocker** — could not continue a required task

Leave outcome and severity blank when coverage is **not tested**.

## Steps

| Step | Coverage | What happened | Outcome | Severity |
| --- | --- | --- | --- | --- |
| 1. Follow the Linux Compose install guide through a running app | tested / not tested | | | |
| 2. Create the owner | tested / not tested | | | |
| 3. Sign in | tested / not tested | | | |
| 4. Add a photographed copy of the stand-in object | tested / not tested | | | |
| 5. Record that the object is kept in a made-up place | tested / not tested | | | |
| 6. Choose an import preset and preview the synthetic CSV | tested / not tested | | | |
| 7. Explicitly confirm and import the previewed CSV | tested / not tested | | | |
| 8. Desktop: find the photographed copy and show its place | tested / not tested | | | |
| 9. Phone: find that same photographed copy and show its place | tested / not tested | | | |
| 10. Optional: Safari sign-in and find-and-locate of that same copy | tested / not tested | | | |
| 11. Optional: real barcode scan | tested / not tested | | | |

If the photographed copy still shows **Unassigned**, mark step 5 as not completed and do not treat steps 8 or 9 as a location pass.

Preset the collector chose for the CSV:

Import happened only after explicit confirmation? yes / no / not tested

## Ranked friction

List only observed problems, worst first. Skip this list if every required step was completed with severity none.

1.
2.
3.

## Recommended next fix batch

Name one bounded batch, or write **no fix needed**.

Recommended batch:
