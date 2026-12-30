# Private Linux installation with Docker Compose

This first install target is a dedicated Ubuntu 24.04 host with rootful Docker
Engine 28 or later, Docker Compose v2, Git, socat, and Python 3.11 or later. Use a
reviewed full commit SHA as the release pin. The application builds from that
checkout and tags its images with the same SHA. Retain the built images for
offline restarts. Rebuilding can fetch newer dependencies allowed by the source.

## Install

From a fresh checkout dedicated to this instance, replace the placeholder with
the reviewed release commit. Use the same Compose project name throughout.

```sh
git clone https://github.com/bclark/relicrat.git
cd relicrat
git checkout --detach YOUR_REVIEWED_FULL_COMMIT_SHA
export RELICRAT_RELEASE="$(git rev-parse HEAD)"
python3 scripts/configure-owner.py --origin http://127.0.0.1:3000 \
  --allow-loopback-http --generate-database-password --output .env

compose() { docker compose -p relicrat -f compose.linux.yaml "$@"; }
docker pull postgres:17-alpine
compose build --pull
compose up -d --wait db
compose run --rm --no-deps api alembic upgrade head
compose up -d --no-build --wait
```

Run this relay on the Linux host in a separate terminal from the checkout,
with the same release export and `compose` function defined above. It binds to
loopback and forwards to the current web container. Start it again after
recreating the web container so it uses the current address.

```sh
web_ip="$(docker inspect "$(compose ps -q web)" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}')"
test -n "$web_ip" && socat TCP4-LISTEN:3000,bind=127.0.0.1,reuseaddr,fork "TCP4:$web_ip:3000"
```

Open `http://127.0.0.1:3000` and sign in. All three containers communicate on
the internal Docker network, which blocks runtime internet access. Database
records and photos live in the project's named volumes. Keep the generated
mode-0600 `.env` private and preserve it across upgrades. Ordinary
`compose down` keeps the volumes. Avoid the volume-removal option.

To use a desktop browser on another machine, forward the loopback port over
SSH and keep the same browser origin.

```sh
ssh -N -L 127.0.0.1:3000:127.0.0.1:3000 YOUR_LINUX_HOST
```

For an Android phone connected to that desktop over USB, enable Android
debugging and run `adb reverse tcp:3000 tcp:3000`, then open the same loopback
URL in the phone browser. The desktop SSH tunnel must stay open when the Linux
host is remote. The automated install test uses desktop and phone browser
profiles on a clean Linux runner.

## Reset the owner password

Create a new file with the same origin. Preserve the original database
password and swap the owner file privately while the app is stopped. The new
owner configuration revokes existing sessions and agent access.

```sh
umask 077
python3 scripts/configure-owner.py --origin http://127.0.0.1:3000 \
  --allow-loopback-http --output .env.owner.next
sed -n '/^POSTGRES_PASSWORD=/p' .env >> .env.owner.next
compose stop web api
mv .env.owner.next .env
compose up -d --no-build --wait
```

## Before upgrading

Keep the old checkout and its images available. With the current release and
`.env` selected, make a new offline backup. Confirm the Docker engine name and
project refer to your instance, and choose a new directory under a private
backup parent. The command pauses API and web writers and restarts them.

```sh
docker --host unix:///var/run/docker.sock info --format '{{.Name}}'
mkdir -m 700 -p backups
python3 scripts/backup.py create --engine YOUR_CONFIRMED_ENGINE_NAME \
  --compose compose.linux.yaml --project relicrat --offline-confirmed \
  backups/NEW_BACKUP_DIRECTORY
```

Check for `manifest.json` and confirm the app is reachable before proceeding.
Retain the backup and matching images and source. See the existing operator
guide for [backup and restore details](backup-restore.md) and the
[replacement-host rehearsal](replacement-recovery.md). Keep the PostgreSQL
major version fixed for application upgrades.

Fetch and check out the new reviewed commit, export its full SHA as above,
and build the new images. Stop web and API before migrating. Run
`compose run --rm --no-deps api alembic upgrade head` and then
`compose up -d --no-build --wait`. If a migration fails, keep the writers
stopped and inspect it before reopening the app.

### Roll back the frame color

Migration `0024_theme_frame` lets a saved theme name the color of the app frame.
Install the migration, API and web together, as above. It changes no saved theme.

To return to a release that ends at `0023_note_history`:

1. Make a new offline backup as described above. To keep a frame color you chose,
   export the theme in Appearance as well.
2. Stop the writers: `compose stop web api`.
3. With the newer checkout and `RELICRAT_RELEASE` still selected, run
   `compose run --rm --no-deps api alembic downgrade 0023_note_history`.
4. Check out the older commit, export its full SHA as `RELICRAT_RELEASE`, and
   start its retained API and web images together with
   `compose up -d --no-build --wait`.
5. Close or reload every open RelicRat tab.

Only the frame color is lost. Do not skip step 3: once a theme was saved by the newer
release, the older API cannot read it, and Appearance stays unavailable until the
downgrade runs. Your collection is not affected. See
[ADR 0007](decisions/0007-appearance.md#the-frame-color-2026-12-29).

### Roll back note editing

Migration `0023_note_history` records note changes in the copy edit history.
Install the migration, API and web together, as above. The newer API cannot save
details or show copy edit history on a database that ends at `0022_games_setup`.
Its errors change nothing, and running the migration fixes them.

To return to a release that ends at `0022_games_setup`:

1. Make a new offline backup as described above.
2. Stop the writers: `compose stop web api`.
3. With the newer checkout and `RELICRAT_RELEASE` still selected, run
   `compose run --rm --no-deps api alembic downgrade 0022_games_setup`. From a
   release that includes `0024_theme_frame`, this also removes a saved frame color.
4. Check out the older commit, export its full SHA as `RELICRAT_RELEASE`, and
   start its retained API and web images together with
   `compose up -d --no-build --wait`.
5. Close or reload every open RelicRat tab.

The downgrade works only if no note was edited after the upgrade. It then removes
two empty columns and changes no copy. If it stops with `Refusing downgrade with
recorded note changes`, nothing was changed. Do not delete history to get past
it. Choose one:

- Keep the newer release. This is the simplest choice. Run
  `compose up -d --no-build --wait` with the newer checkout.
- Run the older release on the newer database: skip step 3 and continue with
  step 4. The older app ignores the two extra columns. Current notes stay as they
  are, but they cannot be edited, and a recorded note change appears in Copy edit
  history as an entry that names the same title twice. Do not run Alembic from
  the older checkout, because it does not know this migration. The full note
  history is there again after returning to the newer release.
- Restore the backup made before the upgrade. This loses everything saved since
  then, so use it only if that is acceptable.

### Roll back the Video games setup choice

Migration `0022_games_setup` adds only the Video games choice in collection
setup. To return to a release that ends at `0021_game_import_recipes`,
downgrade the database before running the older app. This passes through
`0023_note_history` first, so it also refuses once a note was edited. The older app cannot read
a Video games default, and its image does not contain the 0022 downgrade.

1. Make a new offline backup as described above.
2. Stop the writers: `compose stop web api`.
3. With the newer checkout and `RELICRAT_RELEASE` still selected, run
   `compose run --rm --no-deps api alembic downgrade 0021_game_import_recipes`.
   If it fails, keep the writers stopped and inspect it.
4. Check out the older commit, export its full SHA as `RELICRAT_RELEASE`, and
   start its retained API and web images together with
   `compose up -d --no-build --wait`.
5. Close or reload every open RelicRat tab. Do this again after a later upgrade.

Only the Video games setup choice is lost. If Video games was the default for
new items, the default becomes Other finds. Video game copies, all other copies and
all other settings stay as they were. If Video games was selected, the downgrade
also raises the settings revision, so a tab opened before the rollback cannot
save the old choice back. Upgrading again leaves Video games
unselected until the owner chooses it in setup.


## Release regression checks

Every PR runs the clean Ubuntu install journey on desktop Chromium and an
emulated Pixel 7 with browser requests and application egress restricted to the
local install. A separate check starts at immutable v0.1.0 commit
`373873e58e495e09c7e064134909b66266c9692e`, adds copies/photos/boxes on both layouts,
takes a pre-upgrade backup and migrates the same volumes to the candidate.
It compares pre-existing inventory field fingerprints and exact photo bytes,
then tests current intake/import features and container recreation. The test
excludes session counters, the three additive Games fields, the additive
Video games setup choice and the two additive note-history columns from the old-row comparison; it does not ignore changes to existing inventory values.

These checks use disposable synthetic data. They do not perform a live upgrade,
configure your backup destination or certify a particular phone/camera. See the
[release evidence](release-readiness.md) for physical-device checks and limits,
and the [roadmap](roadmap.md) for the current acceptance gates.
