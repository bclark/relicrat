"""Record note changes in the copy edit history.

The upgrade rewrites no row. Existing events keep NULL in both new columns,
which means nothing was recorded about notes; an empty string means there was
no note. Downgrade refuses while any note change is recorded.

The guards that keep every copy recognizable now lock the copy that lost a photo,
by deletion or reassignment, before checking it. Without that lock, removing the
note and the last photo at the same moment could each see the other still in place.
The copy that gains a photo cannot become empty, so it is not locked.

Nothing in the application moves a photo between copies. Any future feature that
does must first lock both copies in ID order, as every batch does. Otherwise it can
deadlock with a batch that holds both; PostgreSQL then cancels one of the two.
"""
from alembic import op
import sqlalchemy as sa

revision = '0023_note_history'
down_revision = '0022_games_setup'
branch_labels = None
depends_on = None

OLD_CHANGE = 'before_title IS DISTINCT FROM after_title OR before_edition_label IS DISTINCT FROM after_edition_label OR before_collection_type IS DISTINCT FROM after_collection_type OR before_record_details IS DISTINCT FROM after_record_details OR before_comic_details IS DISTINCT FROM after_comic_details OR before_barcode IS DISTINCT FROM after_barcode OR before_movie_details IS DISTINCT FROM after_movie_details OR before_custom_details IS DISTINCT FROM after_custom_details OR before_game_contents IS DISTINCT FROM after_game_contents'
NOTE_CHANGE = OLD_CHANGE + ' OR before_description IS DISTINCT FROM after_description'

# A separate statement, so the check after it reads whatever the wait let commit.
# NO KEY UPDATE does not block new photos or history rows for the same copy.
LOCK_COPY = """
            IF TG_TABLE_NAME = 'media_assets' AND TG_OP = 'DELETE' THEN
                PERFORM 1 FROM owned_copies WHERE id = copy_id FOR NO KEY UPDATE;
            END IF;"""
LOCK_PREVIOUS = """
                PERFORM 1 FROM owned_copies WHERE id = OLD.owned_copy_id FOR NO KEY UPDATE;"""


def replace_guards(lock_copy='', lock_previous=''):
    """The 0001 functions, with the given lock statements added."""
    op.execute(f"""
        CREATE OR REPLACE FUNCTION validate_provisional_copy() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE copy_id uuid; valid boolean;
        BEGIN
            IF TG_TABLE_NAME = 'media_assets' THEN
                IF TG_OP = 'DELETE' THEN
                    copy_id := OLD.owned_copy_id;
                ELSE
                    copy_id := NEW.owned_copy_id;
                END IF;
            ELSE
                IF TG_OP = 'DELETE' THEN
                    copy_id := OLD.id;
                ELSE
                    copy_id := NEW.id;
                END IF;
            END IF;{lock_copy}
            SELECT (NULLIF(btrim(coalesce(c.provisional_title, '')), '') IS NOT NULL
                    OR NULLIF(btrim(coalesce(c.description, '')), '') IS NOT NULL
                    OR c.catalog_item_id IS NOT NULL
                    OR EXISTS (SELECT 1 FROM media_assets m WHERE m.owned_copy_id = c.id))
              INTO valid FROM owned_copies c WHERE c.id = copy_id;
            IF valid IS FALSE THEN
                RAISE EXCEPTION 'owned copy % requires a description, title, catalog match, or media asset', copy_id;
            END IF;
            RETURN NULL;
        END $$;
    """)
    op.execute(f"""
        CREATE OR REPLACE FUNCTION validate_previous_media_owner() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.owned_copy_id IS DISTINCT FROM NEW.owned_copy_id THEN{lock_previous}
                IF EXISTS (
                    SELECT 1 FROM owned_copies c
                    WHERE c.id = OLD.owned_copy_id
                      AND c.catalog_item_id IS NULL
                      AND NULLIF(btrim(coalesce(c.provisional_title, '')), '') IS NULL
                      AND NULLIF(btrim(coalesce(c.description, '')), '') IS NULL
                      AND NOT EXISTS (
                          SELECT 1 FROM media_assets m WHERE m.owned_copy_id = c.id
                      )
                ) THEN
                    RAISE EXCEPTION 'owned copy % requires a description, title, catalog match, or media asset', OLD.owned_copy_id;
                END IF;
            END IF;
            RETURN NULL;
        END $$;
    """)


def upgrade():
    op.execute('LOCK TABLE owned_copies, copy_detail_events IN ACCESS EXCLUSIVE MODE')
    op.add_column('copy_detail_events', sa.Column('before_description', sa.Text()))
    op.add_column('copy_detail_events', sa.Column('after_description', sa.Text()))
    op.drop_constraint('details_changed', 'copy_detail_events', type_='check')
    op.create_check_constraint('details_changed', 'copy_detail_events', NOTE_CHANGE)
    op.create_check_constraint('detail_notes_both_recorded', 'copy_detail_events',
                               '(before_description IS NULL) = (after_description IS NULL)')
    replace_guards(LOCK_COPY, LOCK_PREVIOUS)


def downgrade():
    connection = op.get_bind()
    # Wait for saves in progress, then hold out new ones until this commits.
    connection.execute(sa.text('LOCK TABLE owned_copies, copy_detail_events IN ACCESS EXCLUSIVE MODE'))
    recorded = connection.execute(sa.text("""
        SELECT EXISTS (SELECT 1 FROM copy_detail_events
                       WHERE before_description IS NOT NULL OR after_description IS NOT NULL)
    """)).scalar_one()
    if recorded:
        raise RuntimeError('Refusing downgrade with recorded note changes; it would lose their history')
    replace_guards()
    op.drop_constraint('detail_notes_both_recorded', 'copy_detail_events', type_='check')
    op.drop_constraint('details_changed', 'copy_detail_events', type_='check')
    op.create_check_constraint('details_changed', 'copy_detail_events', OLD_CHANGE)
    op.drop_column('copy_detail_events', 'after_description')
    op.drop_column('copy_detail_events', 'before_description')
