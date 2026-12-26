# First-run observer guide

Watch one collector install and use RelicRat from the published guide, without coaching. Fill the [observation template](observation-template.md) during the session. Keep notes private; see the [privacy note](privacy.md).

## Isolated-install prerequisites

Use a disposable Ubuntu 24.04 host that is not the live NAS, private trial, or any existing RelicRat install. Start from an empty Docker engine, or from a host where the Compose project name `relicrat` is unused.

The host needs what the [Linux Compose install guide](../linux-compose-install.md) already names: rootful Docker Engine 28 or later, Docker Compose v2, Git, socat, and Python 3.11 or later.

Also have ready, before the collector sits down:

- The reviewed **full candidate commit SHA** the collector will check out
- A desktop machine that can SSH to the Linux host, plus a desktop browser
- An Android phone with USB debugging available, if you will follow the guide’s phone path
- A stand-in object to photograph (printed card, toy, or other prop). Do not use a real collection or a real room
- A copy of [synthetic-games.csv](synthetic-games.csv) on the machine the collector will use for import
- This guide, a blank observation template, and a way to record the session privately

Do not pre-install RelicRat, create the owner, or open the app for the collector.

## Record before they start

Write these on the template. Do not put them in the public repo or Linear.

- Exact candidate SHA (`git rev-parse HEAD` after checkout, 40 characters)
- Host: Ubuntu version, Docker Engine version, Compose version, architecture
- Desktop browser name and version
- Phone model, OS version, and phone browser name and version
- Whether Safari, a real barcode scan, or any other optional path will be attempted

## No coaching

Give the collector the published install guide, the candidate SHA, and access to the host. Then watch.

Do not explain screens, name buttons, point at the next step, or interpret an error unless the stuck rule below applies. If they ask “is this right?”, ask them to do what they would do alone.

You may hand over the synthetic CSV when they reach import, without saying which preset to choose. The file is built for **CLZ Games**. Record the preset they actually pick.

## When the participant is truly stuck

A collector is truly stuck when they cannot continue a required task after a genuine attempt, or when they ask to stop that task.

1. Wait. Do not jump in at the first pause.
2. Record the step, what they tried, and the on-screen state.
3. If they still cannot continue, mark **could not continue** or **needed help**, with severity.
4. Give only the smallest unblock that lets later required tasks still be observed. Write down the exact help.
5. Do not repair the install yourself unless the session cannot continue at all. If you must stop, mark every later required task **not tested**.

Untested is not a pass.

## Required tasks

Mark each required task tested or not tested.

1. Follow [linux-compose-install.md](../linux-compose-install.md) from a fresh checkout through a running install and the loopback URL.
2. Create the owner with the setup command in that guide, then sign in. The setup command asks for a new owner password in the terminal.
3. Add one copy and attach a photo of the stand-in object.
4. Preview [synthetic-games.csv](synthetic-games.csv) and import it only after an explicit confirmation. Expected preset: **CLZ Games**. A successful preview of this file is 8 valid rows and 8 physical copies in Video games.
5. On the desktop browser, find a saved copy and see where it is located.
6. On the phone, using the guide’s access path, find a saved copy and see where it is located.

Finding a copy is not enough. Record whether they can tell its location, including “no location assigned” if that is what the app shows.

## Optional, if time permits

- Repeat sign-in and find-and-locate in Safari. If Safari is unavailable, mark **not tested**.
- Scan a real barcode on a physical item that is not from a private collection. If you skip this, mark **not tested**. Camera behavior on a physical phone is outside earlier automated evidence.

## After the session

Finish the template: ranked friction, then one bounded fix batch or **no fix needed**. Store filled notes outside this repository.
