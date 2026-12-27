"""Video games is a setup choice with the same rules as the other built-in types."""
import pytest
from sqlalchemy import text
from test_copy_details import context
from test_records_setup import SETTINGS, configure, preferences

LATER_FIELDS = ('comics_enabled', 'comic_fields', 'movies_enabled', 'movie_fields', 'games_enabled')


@pytest.fixture(autouse=True)
def games_off(preferences, context):
    _, engine, _ = context
    yield
    with engine.begin() as db:
        db.execute(text("UPDATE collection_settings SET default_type='other', games_enabled=false, movies_enabled=false, comics_enabled=false WHERE id=1"))


def older_client(api, omitted=('games_enabled',), **values):
    current = api.get(SETTINGS).json()
    body = {key: value for key, value in current.items() if key not in ('revision', *omitted)}
    return api.post(SETTINGS, json={**body, 'expected_revision': current['revision'], **values})


def test_games_can_be_enabled_defaulted_and_cleared_without_touching_other_choices(context):
    api, _, create = context
    copy = create(title='Synthetic game', collection_type='game')
    before = api.get(SETTINGS).json()
    assert before['games_enabled'] is False
    saved = configure(api, status='configured', games_enabled=True, default_type='game')
    assert saved.status_code == 200, saved.text
    assert saved.json() == before | {'status': 'configured', 'games_enabled': True, 'default_type': 'game', 'revision': 1}
    assert api.get(SETTINGS).json() == saved.json()
    assert configure(api).json()['revision'] == 1  # Nothing changed.
    assert configure(api, games_enabled=False).status_code == 422
    assert configure(api, games_enabled='true').status_code == 422
    assert api.get(SETTINGS).json() == saved.json()
    assert configure(api, games_enabled=False, default_type='other').json()['revision'] == 2
    assert configure(api, default_type='game').status_code == 422
    assert api.get('/api/v1/inventory/' + copy['id']).json() == copy


@pytest.mark.parametrize('omitted', [('games_enabled',), LATER_FIELDS])
def test_older_client_keeps_a_stored_video_games_default(context, omitted):
    api, _, _ = context
    configure(api, status='configured', games_enabled=True, default_type='game')
    saved = older_client(api, omitted, record_fields=['artist'])
    assert saved.status_code == 200, saved.text
    assert saved.json()['games_enabled'] is True and saved.json()['default_type'] == 'game'
    assert saved.json()['record_fields'] == ['artist']
    other = older_client(api, omitted, default_type='other')
    assert other.status_code == 200 and other.json()['games_enabled'] is True


def test_older_client_cannot_save_an_invalid_video_games_default(context):
    api, _, _ = context
    before = api.get(SETTINGS).json()
    rejected = older_client(api, default_type='game')
    assert rejected.status_code == 422 and rejected.json()['detail'] == 'Enable Video games before making it the default'
    assert api.get(SETTINGS).json() == before


def test_stale_revision_does_not_change_the_video_games_choice(context):
    api, _, _ = context
    saved = configure(api, status='configured', games_enabled=True, default_type='game').json()
    assert configure(api, expected_revision=saved['revision'] - 1, games_enabled=False, default_type='other').status_code == 409
    assert api.get(SETTINGS).json() == saved
