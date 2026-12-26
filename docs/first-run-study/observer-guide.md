# First-run observer guide

Watch one collector install and use RelicRat from the published guide, without coaching. Fill the [observation template](observation-template.md) during the session. Keep notes private; see the [privacy note](privacy.md).

Read aloud only the collector prompts. Do not read the observer-only section.

## Isolated-install prerequisites

Use a disposable Ubuntu 24.04 host that is not the live NAS, private trial, or any existing RelicRat install. Start from an empty Docker engine, or from a host where the Compose project name `relicrat` is unused.

The host needs what the [Linux Compose install guide](../linux-compose-install.md) already names: rootful Docker Engine 28 or later, Docker Compose v2, Git, socat, and Python 3.11 or later.

Also have ready, before the collector sits down:

- The intended full candidate commit SHA
- A desktop machine that can SSH to the Linux host, plus a desktop browser
- An Android phone with USB debugging enabled, a USB cable, and `adb` on that desktop
- A stand-in object to photograph (printed card, toy, or other prop). Do not use a real collection or a real room
- A copy of [synthetic-games.csv](synthetic-games.csv) on the machine the collector will use for import
- This guide, a blank observation template, and a way to record the session privately

Do not pre-install RelicRat, create the owner, or open the app for the collector.

## Record before they start

Write these on the template. Do not put them in the public repo or Linear.

- Intended candidate SHA, recorded before the session
- Host: Ubuntu version, Docker Engine version, Compose version, architecture
- Desktop browser name and version
- Phone model, OS version, and phone browser name and version
- Whether Safari, a real barcode scan, or any other optional path will be attempted

After the collector checks out the commit, confirm the SHA with `git rev-parse HEAD` and record that 40-character value.

## No coaching

Give the collector the published install guide, the candidate SHA, and access to the host. Then watch.

Do not explain screens, name buttons, point at the next step, or interpret an error unless the stuck rule below applies. If they ask “is this right?”, ask them to do what they would do alone.

You may hand over the synthetic CSV when they reach import. Do not name a preset.

The collector’s clone may contain this folder. If they open `docs/first-run-study`, note that on the template. Do not discuss its contents.

## When the participant is truly stuck

A collector is truly stuck when they cannot continue a required task after a genuine attempt, or when they ask to stop that task.

1. Wait. Do not jump in at the first pause.
2. Record the step, what they tried, and the on-screen state.
3. If they still cannot continue, mark **could not continue** or **needed help**, with severity.
4. Give only the smallest unblock that lets later required tasks still be observed. Write down the exact help.
5. Do not repair the install yourself unless the session cannot continue at all. If you must stop, mark every later required task **not tested**.

Untested is not a pass.

## Collector prompts

Read one prompt at a time. Wait until that task is done, stuck, or skipped.

1. Install RelicRat on this Linux host by following the published guide and the commit we gave you. Stop when you can open the app.
2. Sign in to the app as its owner.
3. Add a copy of this stand-in object, attach a photo of it, and record that it is kept in a made-up place such as Demo Shelf.
4. Import this small practice file. Review what would be added, and add the copies only if you choose to confirm.
5. On this desktop browser, find that photographed copy and show where it is kept.
6. On this phone, find that same photographed copy and show where it is kept.

Optional, if time permits:

7. If Safari is available, sign in there and find that same photographed copy and where it is kept.
8. Scan a real barcode on this practice item. Do not use a private collection.

## Observer only, do not read aloud

Expected results. Record what the collector actually does.

1. They follow [linux-compose-install.md](../linux-compose-install.md) from a fresh checkout through a running install and the loopback URL.
2. Owner creation happens during prompt 1; record it in template row 2. `scripts/configure-owner.py` asks twice for a new owner password of 15–256 characters and does not echo it. The published install guide does not mention that prompt. Record whether the collector notices that a password is required, and whether they can sign in later with it. The sign-in screen asks for **Owner password**.
3. A saved copy can take a photo. Storage is separate. They need a location whose name matches the made-up place, then that copy must show that place. The copy page says **Current location:** and uses **Unassigned** when no place is set. A list row also shows **Unassigned**. If the copy stays **Unassigned**, find-and-locate is not a pass.
4. The practice file is built for **CLZ Games**. A successful preview is 8 valid rows and 8 physical copies in Video games. Other built-in presets reject this file. Import must wait for an explicit confirmation.
5. Desktop find-and-locate must use the same photographed copy from task 3, and the collector must be able to show its place.
6. Phone find-and-locate must use that same photographed copy. The install guide’s phone path is: enable Android debugging, connect the phone to the desktop over USB, run `adb reverse tcp:3000 tcp:3000`, and open the same loopback URL. Keep the desktop SSH tunnel open when the Linux host is remote.

Optional Safari and barcode paths stay **not tested** unless they are actually tried.

## After the session

Finish the template: ranked friction, then one bounded fix batch or **no fix needed**. Store filled notes outside this repository.
