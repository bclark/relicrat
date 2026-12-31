# 0007 — Portable visual themes with AI authoring guidelines

Status: Implemented for review in the synthetic trial; rollout requires migration
0008 and a matching API/web release. Not deployed by this change. The frame color
and the Archivo headings below were added for review on 2026-12-29 and need
migration 0024.

The collector chose colors, body/heading fonts, spacing, corners and density,
with preview and manual controls. AI assistance uses a prompt or Markdown file
describing supported values. There is no embedded model, provider configuration,
API key, or automatic external request.

Use a versioned, closed JSON object. Color roles are six-digit hex values; fonts,
spacing, corners and density are bounded choices. Reject arbitrary CSS, markup,
URLs, external fonts and unknown properties. The API validates both imported and
manually edited themes with the same parser. Require text/link contrast of 4.5:1
against supported surfaces and button text against accent. This palette check
does not certify whole-interface accessibility. Error styling remains fixed.
Compact controls retain 48 px minimum touch targets (44 px before 2026-12-29) and the base font size.

Preview is an authenticated, read-only POST that returns validated values and
allowlisted style properties for an isolated sample. Editing invalidates that
preview. Applying requires an explicit action and the appearance revision.
Persist one active owner theme in a separate singleton PostgreSQL row, with a
row lock and independent revision so collection setup and inventory remain
unchanged. No timestamps are stored: the revision is the conflict token, and
there is no theme history or time-based behavior. A no-op does not increment it.
Uncertain writes are never retried automatically; reload and review are required.

The app loads the theme after authentication; login retains its default styling.
Loading/failure uses the default appearance. The Appearance panel reports a failure
and offers reload; other screens show no appearance messages. Browser loading
can briefly show the default before saved appearance arrives. Local exports are
portable JSON drafts, not an installation format for code. The Markdown download
contains the owner's description, theme, and JSON Schema; users choose what to
share with their AI tool. RelicRat never includes inventory or credentials.

Migration 0008 adds only `appearance_settings`, with a singleton constraint,
nonnegative revision, bounded document, required keys and supported-value checks.
Contrast is enforced by the API on reads/previews/saves; direct SQL is trusted
operator work, and an unreadable stored theme causes a 503. Existing full database
backups include the row. Downgrade locks the table and refuses a customized theme;
export it and deliberately restore the default before a reviewed rollback.
Default-theme revision history is discarded by downgrade. Never roll back the
live trial without verified recovery and an explicit release plan.

Multiple saved themes, automatic device mode, custom fonts, images, layout and
navigation customization, theme history, and an integrated AI provider are outside
this increment. The reusable authoring contract is
[the Markdown guidelines](../../packages/themes/AUTHORING-PROMPT.md).

## Approved factory palette (2026-10-31)

The owner accepted the brand-kit review's ivory/white surfaces, charcoal text and
burgundy shared accent, with sans body/headings, balanced spacing, soft corners
and comfortable density. The portable export is
[relicrat-default.json](../../packages/themes/relicrat-default.json). The dark
preset uses the kit's forest surfaces and contrasting light-gold accent. Approval
covers these application theme values; it does not promote proposed logos,
mascot studies, layouts or brand-wide master specifications.

Migration `0010_brand_default` changes the database column default and updates
only an exact old factory theme whose revision is zero. It increments that row's
revision, so an already open editor cannot overwrite the change with a stale
save. Other saved palettes, including a previously selected old default at a
nonzero revision, remain unchanged. Fresh installations traverse migrations 0008 through 0010 and therefore start with the approved theme at revision one. Login and
the browser's initial fallback use the same approved palette.

Downgrade restores the older column default and translates an exact new factory
theme to the old palette, incrementing its revision again. This includes explicit
selections that exactly match the new factory theme; export it before a reviewed
rollback if that appearance must be retained. Other themes are preserved and
0008's existing guard still refuses their deletion. After a rollback/re-upgrade,
the nonzero revision is preserved: choose Restore default draft, preview and apply
explicitly to adopt the new factory theme again. No live rollout or backup/restore
rehearsal is implied by this implementation.

## The frame color (2026-12-29)

On 2026-12-29 the owner approved the House Colours direction, one new theme color
called `frame`, and Archivo for headings. No other color role, font or font choice
was approved. `frame` colors the bar at the top and marks the current place in the
bottom bar.

**Text on the frame is not a role.** The API chooses it and returns it as the style
`--frame-text`: the theme's `page` or `ink`, whichever contrasts more with the frame,
if that reaches 4.5:1, and otherwise black or white, whichever contrasts more. Black
or white always reaches at least 4.58:1, so every frame color is allowed.

**A theme without a frame gets one when it is read.** This covers themes stored,
exported or shared before the color existed. The rule is fixed:

1. The eight factory colors, whatever the letter case: forest `#29483E`.
2. A theme whose text is darker than its page: the midpoint of `accent` and `ink`,
   channel by channel, rounded down.
3. A theme whose text is lighter than its page: each channel of `page` at 70%, rounded
   down.

`page`, `ink` and `accent` are the only inputs of rules 2 and 3. `mode` is not used,
because it does not have to match the colors. The Archive and After hours presets name
the frame this rule gives them, so an older saved copy looks the same as the preset.

Reading writes nothing. Saving a theme that differs from the stored one only by the
filled-in frame is a no-op, with no new revision. Any other save stores the frame.
The revision, conflict and unclear-save rules are unchanged.

"Sans" headings use Archivo, served by the web app. Themes that chose serif or mono
headings keep them, and body text keeps the system fonts.

### Migration 0024

The check from migration 0008 lists the allowed color names, so the database refused
a stored frame. `0024_theme_frame` replaces that one check with the same rules plus an
optional six-digit `frame`. A null, a malformed frame and any other extra key are still
refused. It takes the same exclusive table lock as 0008 and 0010, and it changes no
stored theme, revision or column default. The default still has eight colors, so a new
installation gets its forest frame from rule 1.

Downgrade removes a stored frame and increments that row's revision, so an editor left
open cannot save the color back. A theme without a frame is not touched. The factory
theme then matches migration 0010 exactly again, whatever frame it had. Only the
owner's choice of frame color is lost; export the theme first to keep it.

### Versions that do not match

| Combination | What happens |
| --- | --- |
| New API, database without 0024 | Reading, preview and the no-op save work, with the frame filled in. Saving a changed theme is refused by the database: the request fails with a server error, nothing is written, and Appearance asks for a reload. Applying the migration fixes it. |
| Old API, database with 0024, no frame saved yet | Everything works as before. |
| Old API, database with 0024, a frame saved | The old API refuses the stored theme with a 503. The app shows its built-in look and Appearance cannot be edited. Inventory is not affected. Downgrade to 0023 with the newer release, or return to the newer release. |
| Old web app, new API | The saved look is applied. The older bar has no frame, so the color is not visible. Appearance shows one color control without a name, and saving or exporting keeps its value. |
| New web app, old API | The frame uses the built-in forest and ivory. |
| New export, old RelicRat | The import is refused because of the unknown key. Removing `frame` from the file makes it importable. |

**Deploy:** back up, stop web and API, apply the migration, then start the new API and
web together. **Roll back:** back up, stop web and API, downgrade to
`0023_note_history` with the newer release still selected, then start the older API and
web together. The older release does not contain migration 0024 and cannot run either
step. See [the install guide](../linux-compose-install.md#roll-back-the-frame-color).
