"""Let a stored theme name the color of the app frame.

Only the theme check changes: colors may hold one more key, frame, with the same
six-digit form as the others. No stored theme, revision or column default changes.
A theme without a frame gets one when the API reads it.

Downgrade removes a stored frame, because the older rule and the older API refuse it.
It increments that row's revision, so an editor left open cannot save it back.
"""
from alembic import op
import sqlalchemy as sa

revision = '0024_theme_frame'
down_revision = '0023_note_history'
branch_labels = None
depends_on = None

OLD_CHECK = "(jsonb_typeof(theme) = 'object' AND octet_length(theme::text) <= 4096 AND theme - ARRAY['schema_version','name','mode','colors','font','heading_font','spacing','corners','density']::text[] = '{}'::jsonb AND theme->'schema_version' = '1'::jsonb AND jsonb_typeof(theme->'name') = 'string' AND char_length(btrim(theme->>'name')) BETWEEN 1 AND 60 AND (theme->>'name') !~ '[[:cntrl:]]' AND theme->>'mode' IN ('light','dark') AND theme->>'font' IN ('sans','serif','mono') AND theme->>'heading_font' IN ('sans','serif','mono') AND theme->>'spacing' IN ('close','balanced','airy') AND theme->>'corners' IN ('square','soft','round') AND theme->>'density' IN ('compact','comfortable') AND jsonb_typeof(theme->'colors') = 'object' AND (theme->'colors') - ARRAY['page','paper','ink','muted','rule','accent','accent_text','soft']::text[] = '{}'::jsonb AND jsonb_typeof(theme->'colors'->'page') = 'string' AND (theme->'colors'->>'page') ~ '^#[0-9a-fA-F]{6}$' AND jsonb_typeof(theme->'colors'->'paper') = 'string' AND (theme->'colors'->>'paper') ~ '^#[0-9a-fA-F]{6}$' AND jsonb_typeof(theme->'colors'->'ink') = 'string' AND (theme->'colors'->>'ink') ~ '^#[0-9a-fA-F]{6}$' AND jsonb_typeof(theme->'colors'->'muted') = 'string' AND (theme->'colors'->>'muted') ~ '^#[0-9a-fA-F]{6}$' AND jsonb_typeof(theme->'colors'->'rule') = 'string' AND (theme->'colors'->>'rule') ~ '^#[0-9a-fA-F]{6}$' AND jsonb_typeof(theme->'colors'->'accent') = 'string' AND (theme->'colors'->>'accent') ~ '^#[0-9a-fA-F]{6}$' AND jsonb_typeof(theme->'colors'->'accent_text') = 'string' AND (theme->'colors'->>'accent_text') ~ '^#[0-9a-fA-F]{6}$' AND jsonb_typeof(theme->'colors'->'soft') = 'string' AND (theme->'colors'->>'soft') ~ '^#[0-9a-fA-F]{6}$') IS TRUE"
# The same rule with one more allowed key. A JSON null is not SQL NULL, so a null frame is refused.
NEW_CHECK = OLD_CHECK.replace("'soft']::text[]", "'soft','frame']::text[]").removesuffix(") IS TRUE") + " AND (theme->'colors'->'frame' IS NULL OR (jsonb_typeof(theme->'colors'->'frame') = 'string' AND (theme->'colors'->>'frame') ~ '^#[0-9a-fA-F]{6}$'))) IS TRUE"


def replace_check(rule):
    op.drop_constraint('appearance_theme', 'appearance_settings', type_='check')
    op.create_check_constraint('appearance_theme', 'appearance_settings', rule)


def upgrade():
    op.execute('LOCK TABLE appearance_settings IN ACCESS EXCLUSIVE MODE')
    replace_check(NEW_CHECK)


def downgrade():
    connection = op.get_bind()
    connection.execute(sa.text('LOCK TABLE appearance_settings IN ACCESS EXCLUSIVE MODE'))
    connection.execute(sa.text("UPDATE appearance_settings SET theme = theme #- '{colors,frame}', revision = revision + 1 WHERE theme->'colors'->'frame' IS NOT NULL"))
    replace_check(OLD_CHECK)
