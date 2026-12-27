"""Note edits change the note, its revision and its history, and nothing else."""
import io
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from PIL import Image
from sqlalchemy import delete, event, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from relicrat.copy_details import DetailError, save_details, save_notes
from relicrat.models import CatalogItem, Category
from test_copy_details import BASE, context, edit
from test_custom_collections import activate
from test_inventory_api import client

pytestmark = pytest.mark.skipif(not os.getenv('TEST_DATABASE_URL'), reason='TEST_DATABASE_URL not configured')
CHANGED = {'description', 'details_revision', 'updated_at'}


def note(api, copy, description, **values):
    return api.post(f"{BASE}/{copy['id']}/notes", json={
        'description': description, 'expected_details_revision': copy['details_revision'],
        'expected_identification_revision': copy['identification_revision'], **values})


def history(api, copy):
    return api.get(f"{BASE}/{copy['id']}/detail-history").json()


def row(connection, copy):
    return dict(connection.execute(text('SELECT * FROM owned_copies WHERE id=:id'), {'id': copy['id']}).mappings().one())


def read(engine, copy):
    with engine.connect() as connection:
        return row(connection, copy)


def add_photo(api, copy):
    output = io.BytesIO()
    Image.new('RGB', (2, 2), (22, 44, 66)).save(output, 'PNG')
    response = api.post(f"{BASE}/{copy['id']}/photos", files={'file': ('synthetic.png', output.getvalue(), 'image/png')})
    assert response.status_code == 201, response.text
    return response.json()


def only_note_changed(before, after, description):
    assert {key for key in before if before[key] != after[key]} <= CHANGED
    assert after['description'] == description
    assert after['details_revision'] == before['details_revision'] + 1
    assert after['updated_at'] > before['updated_at']


def test_save_and_clear_change_only_the_note(context):
    api, engine, create = context
    place = api.post('/api/v1/storage-locations', json={'name': 'Synthetic shelf ' + uuid4().hex}).json()
    copy = create(collection_type='record', record_details={'artist': 'Tideline', 'format': 'Vinyl'},
                  edition_label='Blue vinyl', barcode={'value': '036000291452', 'format': 'UPC_A'})
    try:
        copy = api.post(f"{BASE}/{copy['id']}/location", json={
            'storage_location_id': place['id'], 'expected_storage_revision': 0}).json()
        photo = add_photo(api, copy)
        before = read(engine, copy)
        response = note(api, copy, '  Sleeve has a crease\n\n  Found in a box\t\n')
        assert response.status_code == 200, response.text
        saved, stored = response.json(), read(engine, copy)
        only_note_changed(before, stored, 'Sleeve has a crease\n\n  Found in a box')
        assert saved['description'] == stored['description']
        assert api.get(f"{BASE}/{copy['id']}").json()['description'] == stored['description']
        assert [found['id'] for found in api.get(BASE, params={'q': 'has a CREASE'}).json()] == [copy['id']]
        cleared = note(api, saved, ' \n\t ')
        assert cleared.status_code == 200 and cleared.json()['description'] is None
        only_note_changed(stored, read(engine, copy), None)
        assert api.get(BASE, params={'q': 'has a crease'}).json() == []
        assert [item['id'] for item in api.get(f"{BASE}/{copy['id']}/photos").json()] == [photo['id']]
        assert len(api.get(f"{BASE}/{copy['id']}/locations").json()) == 1
        events = history(api, copy)
        assert [(e['before_description'], e['after_description']) for e in events] == [
            ('', stored['description']), (stored['description'], '')]
        assert [(e['before_revision'], e['after_revision']) for e in events] == [(0, 1), (1, 2)]
        for entry in events:
            for key in [key for key in entry if key.startswith('before_') and key not in ('before_description', 'before_revision')]:
                assert entry[key] == entry['after_' + key.removeprefix('before_')], key
            assert entry['before_title'] == copy['title'] and entry['before_record_details'] == copy['record_details']
    finally:
        with engine.begin() as connection:
            connection.execute(text('UPDATE owned_copies SET storage_location_id=NULL WHERE id=:id'), {'id': copy['id']})
            connection.execute(text('DELETE FROM copy_location_events WHERE owned_copy_id=:id'), {'id': copy['id']})
            connection.execute(text('DELETE FROM storage_locations WHERE id=:id'), {'id': place['id']})


@pytest.mark.parametrize('saved,sent', [('Kept', 'Kept'), ('Kept', ' Kept\n'), (None, None), (None, ''), (None, ' \n ')])
def test_unchanged_note_writes_nothing(context, saved, sent):
    api, engine, create = context
    copy = create(description=saved)
    before = read(engine, copy)
    response = note(api, copy, sent)
    assert response.status_code == 200 and response.json() == copy
    assert read(engine, copy) == before and history(api, copy) == []


def test_other_edits_record_nothing_about_the_note(context):
    api, _, create = context
    copy = create(description='Unmentioned')
    saved = edit(api, copy, title='New title').json()
    assert saved['description'] == 'Unmentioned'
    assert (history(api, copy)[0]['before_description'], history(api, copy)[0]['after_description']) == (None, None)


def test_limits_match_adding_an_item(context):
    api, engine, create = context
    longest = '\u6f22' * 9999 + '\U0001f3b8'
    assert create(description=longest)['description'] == longest
    copy = create()
    before = read(engine, copy)
    assert api.post(BASE, json={'title': 'Too long', 'description': 'x' * 10001}).status_code == 422
    for values in ({'description': 'x' * 10001}, {'description': 'x' * 10000 + ' '}, {'description': 'bad\x00note'},
                   {'description': 7}, {'expected_details_revision': True}, {'expected_details_revision': -1},
                   {'expected_identification_revision': 1.5}, {'title': 'Not accepted here'}):
        assert note(api, copy, **{'description': 'Valid', **values}).status_code == 422, values
    assert api.post(f"{BASE}/{copy['id']}/notes", json={
        'expected_details_revision': 0, 'expected_identification_revision': 0}).status_code == 422
    assert read(engine, copy) == before and history(api, copy) == []
    assert note(api, copy, longest).json()['description'] == longest


def test_stale_revisions_deleted_and_missing_copies(context):
    api, engine, create = context
    copy = create(description='Original')
    newer = edit(api, copy, title='Changed elsewhere').json()
    before = read(engine, copy)
    assert note(api, copy, 'Stale details').status_code == 409
    assert note(api, newer, 'Stale match', expected_identification_revision=1).status_code == 409
    # Even an unchanged note is refused when the page is out of date.
    assert note(api, copy, 'Original').status_code == 409
    assert read(engine, copy) == before
    saved = note(api, newer, 'Second').json()
    assert edit(api, newer, title='Stale title').status_code == 409
    with engine.begin() as connection:
        connection.execute(text('UPDATE owned_copies SET deleted_at=now() WHERE id=:id'), {'id': copy['id']})
    before = read(engine, copy)
    assert note(api, saved, 'Deleted').status_code == 404
    assert note(api, {**saved, 'id': str(uuid4())}, 'Missing').status_code == 404
    assert read(engine, copy) == before


def test_two_saves_at_once_and_history_failure(context):
    api, engine, create = context
    copy, gate = create(), Barrier(2)

    def attempt(save, value):
        with Session(engine, expire_on_commit=False) as db:
            gate.wait()
            try:
                return save(db, UUID(copy['id']), *value, 0, 0).details_revision
            except DetailError as error:
                return error.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(attempt, [save_notes] * 2, [('First',), ('Second',)])) == [1, 409]
    assert len(history(api, copy)) == 1
    copy = create()
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(attempt, [save_notes, save_details], [('Note',), ('Title', 'Edition')])) == [1, 409]
    assert len(history(api, copy)) == 1
    before = read(engine, copy)

    def fail(connection, cursor, statement, parameters, context, executemany):
        if statement.startswith('INSERT INTO copy_detail_events'):
            raise RuntimeError('Synthetic history failure')
    event.listen(engine, 'before_cursor_execute', fail)
    try:
        with Session(engine) as db, pytest.raises(RuntimeError, match='Synthetic history failure'):
            save_notes(db, UUID(copy['id']), 'Must roll back', 1, 0)
    finally:
        event.remove(engine, 'before_cursor_execute', fail)
    assert read(engine, copy) == before and len(history(api, copy)) == 1


def test_last_identifying_note_cannot_be_removed(context):
    api, engine, create = context
    copy = create(title=None, description='Only this note')
    before = read(engine, copy)
    for blank in (None, '', ' \n '):
        response = note(api, copy, blank)
        assert response.status_code == 422
        assert response.json()['detail'] == 'This note is all that identifies this copy. Add a title or a photo before removing it.'
    assert read(engine, copy) == before and history(api, copy) == []
    assert note(api, copy, 'Replaced').status_code == 200
    # Each of the other three is enough on its own.
    photographed = create(title=None, description='Has a photo')
    add_photo(api, photographed)
    assert note(api, photographed, '').status_code == 200
    matched = create(title=None, description='Has a match')
    category, item = uuid4(), uuid4()
    try:
        with Session(engine) as db:
            db.add(Category(id=category, slug=uuid4().hex, name='Synthetic'))
            db.flush()
            db.add(CatalogItem(id=item, category_id=category, identity_key=uuid4().hex, canonical_name='Synthetic item'))
            db.commit()
        matched = api.post(f"{BASE}/{matched['id']}/reconcile", json={'catalog_item_id': str(item), 'expected_revision': 0}).json()
        assert note(api, matched, None).status_code == 200
        assert note(api, create(description='Has a title'), None).status_code == 200
    finally:
        with engine.begin() as connection:
            connection.execute(text('DELETE FROM reconciliation_events WHERE owned_copy_id=:id'), {'id': matched['id']})
            connection.execute(text("UPDATE owned_copies SET catalog_item_id=NULL, provisional_title='Done' WHERE id=:id"), {'id': matched['id']})
            connection.execute(delete(CatalogItem).where(CatalogItem.id == item))
            connection.execute(delete(Category).where(Category.id == category))


REMOVE_PHOTO = 'DELETE FROM media_assets WHERE owned_copy_id=:id'
GIVE_PHOTO_AWAY = 'UPDATE media_assets SET owned_copy_id=:other WHERE owned_copy_id=:id'
REMOVE_TITLE = 'UPDATE owned_copies SET provisional_title=NULL WHERE id=:id'
REMOVE_NOTE = 'UPDATE owned_copies SET description=NULL WHERE id=:id'


def wait_until_blocked(engine, count=1):
    """Wait for a database session to queue behind another one's lock."""
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        with engine.connect() as connection:
            if connection.scalar(text("""SELECT count(*) FROM pg_stat_activity
                WHERE datname=current_database() AND wait_event_type='Lock'""")) >= count:
                return
        time.sleep(.02)
    raise AssertionError('No session waited for the lock')


@pytest.mark.parametrize('statement', [REMOVE_PHOTO, GIVE_PHOTO_AWAY, REMOVE_TITLE])
@pytest.mark.parametrize('note_first', [True, False])
def test_database_refuses_two_removals_that_each_look_safe(context, statement, note_first):
    """The first removal is checked but not committed while the second runs. The second must wait, then fail."""
    api, engine, create = context
    copy, other = create(description='The note'), create()
    if statement != REMOVE_TITLE:
        add_photo(api, copy)
        with engine.begin() as connection:
            connection.execute(text(REMOVE_TITLE), {'id': copy['id']})
    values = {'id': copy['id'], 'other': other['id']}

    def remove(connection, sql):
        connection.execute(text(sql), values)
        connection.execute(text('SET CONSTRAINTS ALL IMMEDIATE'))  # Run the guard now instead of at commit.

    def later(sql):
        with engine.begin() as connection:
            remove(connection, sql)
    first, second = (REMOVE_NOTE, statement) if note_first else (statement, REMOVE_NOTE)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with engine.begin() as connection:
            remove(connection, first)
            result = pool.submit(later, second)
            wait_until_blocked(engine)
        with pytest.raises(DBAPIError, match='requires a description, title'):
            result.result(timeout=10)
    stored = read(engine, copy)
    assert stored['provisional_title'] or stored['description'] or api.get(f"{BASE}/{copy['id']}/photos").json()


@pytest.mark.parametrize('statement', [REMOVE_PHOTO, GIVE_PHOTO_AWAY])
def test_clearing_through_the_api_never_races_a_photo_away(context, statement):
    api, engine, create = context
    copy, other = create(title=None, description='The note'), create()
    add_photo(api, copy)
    values, ready, release = {'id': copy['id'], 'other': other['id']}, threading.Event(), threading.Event()

    # The API has checked the photo and is about to save when the photo is removed.
    def pause(connection, cursor, sql, parameters, context, executemany):
        if sql.startswith('INSERT INTO copy_detail_events'):
            ready.set()
            assert release.wait(10)

    def clear():
        with Session(engine, expire_on_commit=False) as db:
            return save_notes(db, UUID(copy['id']), None, 0, 0).description

    def remove():
        with engine.begin() as connection:
            connection.execute(text(statement), values)
    event.listen(engine, 'before_cursor_execute', pause)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            cleared = pool.submit(clear)
            assert ready.wait(10)
            removed = pool.submit(remove)
            wait_until_blocked(engine)
            release.set()
            assert cleared.result(timeout=10) is None
            with pytest.raises(DBAPIError, match='requires a description, title'):
                removed.result(timeout=10)
    finally:
        release.set()
        event.remove(engine, 'before_cursor_execute', pause)
    assert len(api.get(f"{BASE}/{copy['id']}/photos").json()) == 1
    # The photo removed first: the API sees that and refuses.
    copy = create(title=None, description='The note')
    add_photo(api, copy)
    remove_values = {'id': copy['id'], 'other': other['id']}
    with engine.begin() as connection:
        connection.execute(text(statement), remove_values)
    assert note(api, copy, None).status_code == 422


def photo_owners(api, *copies):
    return [[photo['id'] for photo in api.get(f"{BASE}/{copy['id']}/photos").json()] for copy in copies]


def test_photos_that_swap_copies_at_the_same_moment_both_move(context):
    """Each guard locks only the copy that lost a photo, so neither waits for the other."""
    api, engine, create = context
    one, two = create(), create()
    first, second = add_photo(api, one)['id'], add_photo(api, two)['id']
    move = text('UPDATE media_assets SET owned_copy_id=:copy WHERE id=:photo')
    with engine.connect() as left, engine.connect() as right:
        for connection in (left, right):
            connection.execute(text("SET LOCAL lock_timeout = '5s'"))
        left.execute(move, {'photo': first, 'copy': two['id']})
        right.execute(move, {'photo': second, 'copy': one['id']})
        # Both moves are made and both guards run before either commits.
        for connection in (left, right):
            connection.execute(text('SET CONSTRAINTS ALL IMMEDIATE'))
        left.commit()
        right.commit()
    assert photo_owners(api, one, two) == [[second], [first]]


@pytest.mark.parametrize('batch_first', [True, False])
@pytest.mark.parametrize('downward', [True, False])
def test_moving_a_photo_after_locking_both_copies_in_order_never_deadlocks(context, batch_first, downward):
    """The rule for any future feature that moves photos: lock both copies in ID order first, as batches do."""
    api, engine, create = context
    copies = sorted([create(), create()], key=lambda copy: UUID(copy['id']))
    source, target = reversed(copies) if downward else copies
    photo = add_photo(api, source)['id']
    values = {'one': source['id'], 'two': target['id'], 'photo': photo}

    def locked(connection, sql):
        connection.execute(text('SELECT id FROM owned_copies WHERE id IN (:one, :two) ORDER BY id FOR UPDATE'), values)
        connection.execute(text(sql), values)

    def later(sql):
        with engine.begin() as connection:
            locked(connection, sql)
    batch = "UPDATE owned_copies SET description='Batch' WHERE id IN (:one, :two)"
    move = 'UPDATE media_assets SET owned_copy_id=:two WHERE id=:photo'
    first, second = (batch, move) if batch_first else (move, batch)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with engine.begin() as connection:
            locked(connection, first)
            result = pool.submit(later, second)
            wait_until_blocked(engine)
        result.result(timeout=10)
    assert photo_owners(api, source, target) == [[], [photo]]
    assert [read(engine, copy)['description'] for copy in copies] == ['Batch', 'Batch']


def test_last_note_and_title_removed_through_the_api_at_once(context):
    api, engine, create = context
    copy, gate = create(description='The note'), Barrier(2)

    def attempt(save, value):
        with Session(engine, expire_on_commit=False) as db:
            gate.wait()
            try:
                return save(db, UUID(copy['id']), *value, 0, 0).details_revision
            except DetailError as error:
                return error.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(attempt, [save_notes, save_details], [(None,), (None, None)])) == [1, 409]
    current = api.get(f"{BASE}/{copy['id']}").json()
    remaining = note(api, current, None) if current['description'] else edit(api, current, title=None)
    assert remaining.status_code == 422


def test_database_requires_both_sides_of_a_note_change(context):
    api, engine, create = context
    copy = create()
    insert = """INSERT INTO copy_detail_events
        (id,owned_copy_id,before_title,after_title,before_description,after_description,identification_revision,before_revision,after_revision)
        VALUES (:id,:copy,'Same',:title,:before,:after,0,0,1)"""
    for title, before, after in (('Same', None, None), ('Same', 'x', 'x'), ('Same', None, 'x'), ('Other', '', None)):
        with pytest.raises(DBAPIError), engine.begin() as connection:
            connection.execute(text(insert), {'id': uuid4(), 'copy': copy['id'], 'title': title, 'before': before, 'after': after})
    with engine.begin() as connection:
        connection.execute(text(insert), {'id': uuid4(), 'copy': copy['id'], 'title': 'Same', 'before': '', 'after': 'x'})


def test_custom_collection_copy_keeps_its_membership_and_observations(client):
    api, db = client
    collection = activate(api)
    request, observed = str(uuid4()), {'accessories': 'Two synthetic swords', 'condition': 'Unknown'}
    copy = api.post(f"/api/v1/custom-collections/{collection['id']}/copies", json={
        'request_id': request, 'title': 'Leonardo', 'custom_details': observed, 'description': 'First note'}).json()
    before = row(db, copy)
    response = note(api, copy, 'Second note')
    assert response.status_code == 200, response.text
    after = row(db, copy)
    assert {key for key in before if before[key] != after[key]} <= CHANGED and after['description'] == 'Second note'
    assert response.json()['custom_collection_name'] == collection['name']
    entry = history(api, copy)[0]
    assert entry['before_custom_details'] == entry['after_custom_details'] == observed
    assert (entry['before_description'], entry['after_description']) == ('First note', 'Second note')
    assert note(api, response.json(), '').json()['description'] is None
