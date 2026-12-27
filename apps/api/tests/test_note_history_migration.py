"""Migration 0023 adds note history, rewrites no row and never drops recorded notes."""
import os
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

pytestmark = pytest.mark.skipif(not os.getenv('TEST_DATABASE_URL'), reason='TEST_DATABASE_URL not configured')
OLD, NEW = '0022_games_setup', '0023_note_history'
ADDED = {'before_description': None, 'after_description': None}
SCHEMA = """SELECT c.conname AS name, pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c
    WHERE c.conrelid IN ('owned_copies'::regclass, 'copy_detail_events'::regclass)
    UNION ALL SELECT proname, prosrc FROM pg_proc WHERE proname IN ('validate_provisional_copy', 'validate_previous_media_owner')
    UNION ALL SELECT table_name || '.' || column_name, data_type || is_nullable FROM information_schema.columns
    WHERE table_name IN ('owned_copies', 'copy_detail_events') ORDER BY 1, 2"""


@pytest.fixture
def old_history():
    """Copies and edit events as earlier releases saved them, stored on the 0022 schema."""
    engine, config = create_engine(os.environ['TEST_DATABASE_URL']), Config('alembic.ini')
    noted, bare = uuid4(), uuid4()

    def execute(sql, **values):
        with engine.begin() as db:
            db.execute(text(sql), values)

    def rows(table):
        key = 'id' if table == 'owned_copies' else 'owned_copy_id'
        with engine.connect() as db:
            return [dict(row) for row in db.execute(
                text(f'SELECT *, xmin::text AS written_by FROM {table} WHERE {key} IN (:a, :b) ORDER BY id'), {'a': noted, 'b': bare}).mappings()]

    def schema():
        with engine.connect() as db:
            return [tuple(row) for row in db.execute(text(SCHEMA))]
    command.downgrade(config, OLD)
    try:
        execute("""INSERT INTO owned_copies(id,provisional_title,description,collection_type,record_details,edition_label,details_revision)
            VALUES (:id,'Harbor Lights',E'Creased sleeve\\nSecond line','record','{"artist":"Tideline"}','Blue vinyl',2)""", id=noted)
        execute("INSERT INTO owned_copies(id,provisional_title,collection_type,game_contents,details_revision) VALUES (:id,'Space Mission','game','{\"manual\":\"missing\"}',1)", id=bare)
        # The oldest events predate collection types, so most of their columns are empty.
        execute("""INSERT INTO copy_detail_events(id,owned_copy_id,before_title,after_title,identification_revision,before_revision,after_revision,created_at)
            VALUES (:event,:id,'Harbor Lights - blue vinyl','Harbor Lights',0,0,1,'2026-10-29T12:00:00Z')""", event=uuid4(), id=noted)
        execute("""INSERT INTO copy_detail_events(id,owned_copy_id,before_title,after_title,before_edition_label,after_edition_label,
            before_collection_type,after_collection_type,before_record_details,after_record_details,before_comic_details,after_comic_details,
            before_movie_details,after_movie_details,before_barcode,after_barcode,before_game_contents,after_game_contents,
            identification_revision,before_revision,after_revision)
            VALUES (:event,:id,'Harbor Lights','Harbor Lights',NULL,'Blue vinyl','other','record','{}','{"artist":"Tideline"}',
            '{}','{}','{}','{}','{}','{"value":"036000291452","format":"UPC_A"}','{}','{}',1,1,2)""", event=uuid4(), id=noted)
        execute("""INSERT INTO copy_detail_events(id,owned_copy_id,before_title,after_title,before_game_contents,after_game_contents,
            identification_revision,before_revision,after_revision)
            VALUES (:event,:id,'Space Mission','Space Mission','{}','{"manual":"missing"}',0,0,1)""", event=uuid4(), id=bare)
        yield engine, config, execute, rows, schema, noted
    finally:
        execute('DELETE FROM copy_detail_events WHERE owned_copy_id IN (:a, :b)', a=noted, b=bare)
        execute('DELETE FROM owned_copies WHERE id IN (:a, :b)', a=noted, b=bare)
        command.upgrade(config, 'head')
        engine.dispose()


def test_round_trip_preserves_every_row_and_the_old_schema(old_history):
    engine, config, execute, rows, schema, noted = old_history
    copies, events, old_schema = rows('owned_copies'), rows('copy_detail_events'), schema()
    assert len(copies) == 2 and len(events) == 3 and not ADDED.keys() & events[0].keys()
    command.upgrade(config, NEW)
    # The writing transaction is part of each row, so equal rows were not rewritten.
    assert rows('owned_copies') == copies
    assert rows('copy_detail_events') == [entry | ADDED for entry in events]
    upgraded = schema()
    assert upgraded != old_schema
    command.downgrade(config, OLD)
    assert rows('owned_copies') == copies and rows('copy_detail_events') == events
    assert schema() == old_schema
    command.upgrade(config, NEW)
    assert rows('owned_copies') == copies and schema() == upgraded
    assert rows('copy_detail_events') == [entry | ADDED for entry in events]


@pytest.mark.parametrize('before,after', [('', 'First note'), ('Only note', ''), ('One', 'Two')])
def test_downgrade_refuses_to_lose_a_recorded_note(old_history, before, after):
    engine, config, execute, rows, schema, noted = old_history
    command.upgrade(config, NEW)
    entry = uuid4()
    execute("""INSERT INTO copy_detail_events(id,owned_copy_id,before_title,after_title,before_description,after_description,
        identification_revision,before_revision,after_revision) VALUES (:event,:id,'Harbor Lights','Harbor Lights',:before,:after,0,2,3)""",
            event=entry, id=noted, before=before, after=after)
    copies, events, current = rows('owned_copies'), rows('copy_detail_events'), schema()
    with pytest.raises(RuntimeError, match='Refusing downgrade with recorded note changes'):
        command.downgrade(config, OLD)
    assert rows('owned_copies') == copies and rows('copy_detail_events') == events and schema() == current
    with engine.connect() as db:
        assert db.scalar(text('SELECT version_num FROM alembic_version')) == NEW
    command.upgrade(config, 'head')
    # An earlier release leaves both columns out, which still reads as not recorded.
    execute("""INSERT INTO copy_detail_events(id,owned_copy_id,before_title,after_title,identification_revision,before_revision,after_revision)
        VALUES (:event,:id,'Harbor Lights','Harbour Lights',0,3,4)""", event=uuid4(), id=noted)
    with pytest.raises(IntegrityError):
        execute("""INSERT INTO copy_detail_events(id,owned_copy_id,before_title,after_title,identification_revision,before_revision,after_revision)
            VALUES (:event,:id,'Same','Same',0,4,5)""", event=uuid4(), id=noted)
