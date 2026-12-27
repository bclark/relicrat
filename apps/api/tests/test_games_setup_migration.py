"""Migration 0022 adds the Video games setup choice and nothing else."""
import os
import uuid
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from test_copy_details import context

pytestmark = pytest.mark.skipif(not os.getenv('TEST_DATABASE_URL'), reason='TEST_DATABASE_URL not configured')
OLD, NEW = '0021_game_import_recipes', '0022_games_setup'
SETTINGS = '/api/v1/collection-settings'
TYPES = ('other', 'record', 'comic', 'movie', 'game')


@pytest.fixture
def populated():
    """One copy of each type and customized settings, stored on the 0021 schema."""
    engine = create_engine(os.environ['TEST_DATABASE_URL'])
    config = Config('alembic.ini')
    ids = [uuid.uuid4() for _ in TYPES]

    def execute(sql, **values):
        with engine.begin() as db:
            db.execute(text(sql), values)

    def rows(sql):
        with engine.connect() as db:
            return [dict(row) for row in db.execute(text(sql)).mappings()]

    def copies():
        return [row for row in rows('SELECT * FROM owned_copies ORDER BY id') if row['id'] in ids]

    def settings():
        found = rows('SELECT * FROM collection_settings')
        assert len(found) == 1
        return found[0]

    original = settings()
    command.downgrade(config, OLD)
    try:
        for ident, kind in zip(ids, TYPES):
            execute('INSERT INTO owned_copies(id,provisional_title,collection_type) VALUES (:id,:title,:kind)',
                    id=ident, title='Synthetic ' + kind, kind=kind)
        execute("""UPDATE owned_copies SET game_contents='{"manual":"missing"}' WHERE id=:id""", id=ids[-1])
        execute("""UPDATE collection_settings SET status='configured', records_enabled=true, comics_enabled=true,
            movies_enabled=true, default_type='movie', record_fields='["artist"]', comic_fields='["publisher"]',
            movie_fields='["studio"]', revision=7 WHERE id=1""")
        yield config, execute, settings, copies
    finally:
        command.upgrade(config, 'head')
        execute('DELETE FROM owned_copies WHERE id = ANY(:ids)', ids=ids)
        execute("""UPDATE collection_settings SET status=:status, records_enabled=false, comics_enabled=false,
            movies_enabled=false, games_enabled=false, default_type='other',
            record_fields='["artist","format","edition","notes"]',
            comic_fields='["issue_number","publisher","edition","notes"]',
            movie_fields='["media_format","studio","edition","notes"]', revision=:revision WHERE id=1""",
                status=original['status'], revision=original['revision'])
        engine.dispose()


def test_upgrade_preserves_every_existing_setting_and_copy(populated):
    config, execute, settings, copies = populated
    old_settings, old_copies = settings(), copies()
    assert len(old_copies) == 5 and 'games_enabled' not in old_settings
    command.upgrade(config, NEW)
    upgraded = settings()
    assert upgraded.pop('games_enabled') is False
    assert upgraded == old_settings and upgraded['revision'] == 7
    assert copies() == old_copies
    for change in ("default_type='game'", "games_enabled=NULL", "default_type='toy'",
                   "comics_enabled=false, default_type='comic'"):
        with pytest.raises(IntegrityError):
            execute(f'UPDATE collection_settings SET {change} WHERE id=1')
    execute("UPDATE collection_settings SET games_enabled=true, default_type='game' WHERE id=1")
    with pytest.raises(IntegrityError):
        execute('UPDATE collection_settings SET games_enabled=false WHERE id=1')


def rolled_back(before, after):
    """The settings row expected at 0021, given the rows on either side of the downgrade."""
    expected = {key: value for key, value in before.items() if key != 'games_enabled'}
    if before['games_enabled']:
        assert after['updated_at'] > before['updated_at']
        expected |= {'revision': before['revision'] + 1, 'updated_at': after['updated_at']}
        if before['default_type'] == 'game':
            expected['default_type'] = 'other'
    return expected


@pytest.mark.parametrize('enabled,default,expected', [
    (True, 'game', 'other'), (True, 'movie', 'movie'), (False, 'movie', 'movie'), (False, 'other', 'other')])
def test_downgrade_loses_only_the_video_games_choice(populated, enabled, default, expected):
    config, execute, settings, copies = populated
    old_copies = copies()
    command.upgrade(config, NEW)
    with_choice = "UPDATE collection_settings SET games_enabled=:enabled, default_type=:default WHERE id=1"
    execute(with_choice, enabled=enabled, default=default)
    before = settings()
    command.downgrade(config, OLD)  # Video game copies exist and must not block it.
    after = settings()
    assert after == rolled_back(before, after)
    assert after['default_type'] == expected and after['revision'] == (8 if enabled else 7)
    assert copies() == old_copies
    with pytest.raises(IntegrityError):  # The 0021 rule is back.
        execute("UPDATE collection_settings SET default_type='game' WHERE id=1")
    command.upgrade(config, NEW)
    assert settings() == after | {'games_enabled': False}
    assert copies() == old_copies


@pytest.mark.parametrize('default', ['game', 'movie'])
def test_tab_opened_before_a_rollback_cannot_restore_the_choice(populated, context, default):
    config, execute, settings, _ = populated
    api, engine, _ = context
    command.upgrade(config, NEW)
    execute('UPDATE collection_settings SET games_enabled=true, default_type=:default WHERE id=1', default=default)
    tab = api.get(SETTINGS).json()
    engine.dispose()
    command.downgrade(config, OLD)
    command.upgrade(config, NEW)
    before = settings()
    body = {key: value for key, value in tab.items() if key != 'revision'}
    assert api.post(SETTINGS, json={**body, 'expected_revision': tab['revision']}).status_code == 409
    assert settings() == before and before['games_enabled'] is False
    # After a reload the owner can choose it again.
    current = api.get(SETTINGS).json()
    assert api.post(SETTINGS, json={**body, 'expected_revision': current['revision']}).status_code == 200
