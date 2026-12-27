"""Let collectors choose Video games in setup.

The upgrade changes no existing preference, revision or copy. Downgrade drops
only the Video games setup choice: a Video games default becomes Other. Taking a
choice away raises the settings revision, so a tab opened before the downgrade
cannot save it back after a later upgrade. Video game copies were valid before
this migration, so they never block it.
"""
from alembic import op
import sqlalchemy as sa

revision = '0022_games_setup'
down_revision = '0021_game_import_recipes'
branch_labels = None
depends_on = None

OLD_DEFAULT = "default_type::text IN ('other'::text, 'record'::text, 'comic'::text, 'movie'::text) AND (default_type <> 'record' OR records_enabled) AND (default_type <> 'comic' OR comics_enabled) AND (default_type <> 'movie' OR movies_enabled)"
NEW_DEFAULT = "default_type::text IN ('other'::text, 'record'::text, 'comic'::text, 'movie'::text, 'game'::text) AND (default_type <> 'record' OR records_enabled) AND (default_type <> 'comic' OR comics_enabled) AND (default_type <> 'movie' OR movies_enabled) AND (default_type <> 'game' OR games_enabled)"


def upgrade():
    op.add_column('collection_settings', sa.Column('games_enabled', sa.Boolean(), nullable=False, server_default='false'))
    op.drop_constraint('collection_settings_default', 'collection_settings', type_='check')
    op.create_check_constraint('collection_settings_default', 'collection_settings', NEW_DEFAULT)


def downgrade():
    # Hold out other writers so no Video games choice appears after the update.
    op.execute('LOCK TABLE collection_settings IN ACCESS EXCLUSIVE MODE')
    op.execute("""UPDATE collection_settings
        SET default_type = CASE WHEN default_type = 'game' THEN 'other' ELSE default_type END,
            revision = revision + 1, updated_at = now()
        WHERE games_enabled OR default_type = 'game'""")
    op.drop_constraint('collection_settings_default', 'collection_settings', type_='check')
    op.create_check_constraint('collection_settings_default', 'collection_settings', OLD_DEFAULT)
    op.drop_column('collection_settings', 'games_enabled')
