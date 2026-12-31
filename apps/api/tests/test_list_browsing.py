"""Optional list parameters: nested places, group order, and places as groups. All of them only read."""
import uuid

import pytest
from sqlalchemy import event, text

from test_custom_browsing import custom
from test_custom_collections import activate
from test_inventory_api import client, pytestmark  # noqa: F401
from test_location_copy_counts import place

INV = '/api/v1/inventory'
GROUPS = '/api/v1/collection-groups'


def add(api, title, where=None, kind='comic', **extra):
    copy = api.post(INV, json={'title': title, 'collection_type': kind, **extra})
    assert copy.status_code == 201, copy.text
    copy = copy.json()
    if where:
        moved = api.post(f"{INV}/{copy['id']}/location", json={
            'storage_location_id': where['id'], 'expected_storage_revision': 0})
        assert moved.status_code == 200, moved.text
    return copy['id']


def get(api, path, **params):
    response = api.get(path, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def ids(api, **params):
    return [row['id'] for row in get(api, INV, **params)]


def remove(connection, ident):
    connection.execute(text('UPDATE owned_copies SET deleted_at=now() WHERE id=:id'), {'id': ident})


def house(api):
    study = place(api, 'Study')
    shelf = place(api, 'Shelf', study)
    box = place(api, 'Box', shelf)
    attic = place(api, 'Attic')
    return study, shelf, box, attic


def test_nested_places_at_any_depth_in_lists_counts_and_totals(client):
    api, connection = client
    study, shelf, box, attic = house(api)
    chain = [box]
    for depth in range(12):
        chain.append(place(api, f'Inner {depth}', chain[-1]))
    direct, shelved, boxed = add(api, 'In study', study), add(api, 'On shelf', shelf), add(api, 'In box', box)
    deepest = add(api, 'Deepest', chain[-1])
    gone = add(api, 'Removed', box)
    remove(connection, gone)
    add(api, 'Elsewhere', attic)
    add(api, 'Loose')
    nested = {'storage_location_id': study['id'], 'include_nested': True}
    assert set(ids(api, **nested)) == {direct, shelved, boxed, deepest}
    assert len(ids(api, **nested)) == 4
    assert get(api, GROUPS, split_custom=True, **nested)[0]['copy_count'] == 4
    assert {g['label'] for g in get(api, GROUPS, collection_type='comic', **nested)} == {'In study', 'On shelf', 'In box', 'Deepest'}
    assert set(ids(api, storage_location_id=box['id'], include_nested=True)) == {boxed, deepest}
    assert ids(api, storage_location_id=str(uuid.uuid4()), include_nested=True) == []
    total = get(api, '/api/v1/storage-locations/copy-counts', location_id=study['id'])['totals'][study['id']]
    assert total == len(ids(api, **nested))


def test_nested_places_combine_with_every_other_filter(client):
    api, connection = client
    study, _, box, attic = house(api)
    goal = activate(api)['id']
    album = add(api, 'Needle album', box, 'record', record_details={'artist': 'The Paper Boats'})
    comic = add(api, 'Needle comic', study)
    add(api, 'Needle comic', attic)
    find = add(api, 'Plain find', box, 'other')
    figure = custom(api, goal, 'Needle figure')['id']
    connection.execute(text('UPDATE owned_copies SET storage_location_id=:place WHERE id=:id'), {'place': box['id'], 'id': figure})
    game = add(api, 'Needle game', box, 'game')
    nested = {'storage_location_id': study['id'], 'include_nested': True}
    for filters, wanted in [
        ({}, {album, comic, find, figure, game}), ({'q': 'needle'}, {album, comic, figure, game}),
        ({'collection_type': 'record'}, {album}), ({'collection_type': 'game'}, {game}),
        ({'collection_type': 'comic', 'group': 'Needle comic'}, {comic}),
        ({'collection_type': 'other'}, {find, figure}), ({'collection_type': 'other', 'exclude_custom': True}, {find}),
        ({'custom_collection_id': goal}, {figure}), ({'custom_collection_id': goal, 'q': 'nothing'}, set()),
        ({'import_batch_id': str(uuid.uuid4())}, set()),
    ]:
        assert set(ids(api, **nested, **filters)) == wanted, filters
        if 'group' not in filters:
            assert sum(g['copy_count'] for g in get(api, GROUPS, group_by='place', **nested, **filters)) == len(wanted), filters
    for sort in ('recent', 'title'):
        assert set(ids(api, **nested, sort=sort)) == {album, comic, find, figure, game}
    assert ids(api, **nested, collection_type='record', sort='artist') == [album]


def test_a_stored_cycle_ends(client):
    api, connection = client
    first = place(api, 'First')
    second = place(api, 'Second', first)
    third = place(api, 'Third', second)
    a, b = add(api, 'One', first), add(api, 'Two', third)
    # The hierarchy trigger refuses this, so bad data has to be written around it.
    connection.execute(text('SET LOCAL session_replication_role = replica'))
    connection.execute(text("SET LOCAL statement_timeout = '5s'"))
    connection.execute(text('UPDATE storage_locations SET parent_id=:parent WHERE id=:id'), {'parent': third['id'], 'id': first['id']})
    connection.execute(text('SET LOCAL session_replication_role = origin'))
    for start in (first, second, third):
        nested = {'storage_location_id': start['id'], 'include_nested': True}
        assert set(ids(api, **nested)) == {a, b}
        assert sum(g['copy_count'] for g in get(api, GROUPS, **nested)) == 2
    paths = {g['label']: g['path'] for g in get(api, GROUPS, group_by='place')}
    assert paths == {'First': ['Second', 'Third', 'First'], 'Third': ['First', 'Second', 'Third']}


def test_leaving_the_parameters_out_changes_nothing(client):
    api, _ = client
    study, _, box, _ = house(api)
    direct = add(api, 'Same', study)
    boxed = add(api, 'Same', box)
    loose = add(api, 'Other')
    # The exact match, order and fields that existing callers get.
    assert ids(api, storage_location_id=study['id']) == ids(api, storage_location_id=study['id'], include_nested=False) == [direct]
    assert set(ids(api)) == {direct, boxed, loose}
    everything = get(api, INV)
    assert everything == sorted(everything, key=lambda row: (row['created_at'], row['id']), reverse=True)
    assert get(api, GROUPS) == [{'collection_type': 'comic', 'value': None, 'label': 'Comics', 'copy_count': 3}]
    assert get(api, GROUPS, storage_location_id=study['id'], collection_type='comic') == [
        {'collection_type': 'comic', 'value': 'Same', 'label': 'Same', 'copy_count': 1}]
    assert set(get(api, INV)[0]) == {
        'id', 'title', 'description', 'collection_type', 'custom_collection_id', 'custom_collection_name', 'custom_details', 'barcode',
        'record_details', 'movie_details', 'game_contents', 'comic_details', 'edition_label', 'details_revision', 'catalog_item_id',
        'release_id', 'storage_location_id', 'storage_location_name', 'preview_photo_id', 'preview_photo_role', 'identification_status',
        'storage_revision', 'identification_revision', 'ownership_status', 'created_at', 'updated_at'}


def test_impossible_combinations_are_refused(client):
    api, _ = client
    somewhere = place(api, 'Somewhere')['id']
    for path in (INV, GROUPS):
        assert api.get(path, params={'include_nested': True}).status_code == 422
        assert api.get(path, params={'include_nested': True, 'unassigned': True}).status_code == 422
        assert api.get(path, params={'include_nested': True, 'unassigned': True, 'storage_location_id': somewhere}).status_code == 422
    for params in ({}, {'collection_type': 'other'}, {'collection_type': 'game'}, {'custom_collection_id': str(uuid.uuid4())}):
        assert api.get(INV, params={'group_order': 'type', **params}).status_code == 422, params
    assert api.get(INV, params={'group_order': 'shelf'}).status_code == 422
    assert api.get(GROUPS, params={'group_by': 'type'}).status_code == 422
    for kind in ('other', 'game'):
        assert api.get(GROUPS, params={'collection_type': kind}).status_code == 422
    assert api.get(GROUPS, params={'custom_collection_id': str(uuid.uuid4()), 'exclude_custom': True}).status_code == 422
    assert api.get(GROUPS, params={'import_batch_id': 'bad'}).status_code == 422
    assert api.get(GROUPS, params={'group_by': 'place', 'limit': 101}).status_code == 422
    api.headers.pop('authorization', None)
    api.cookies.clear()
    assert api.get(GROUPS, params={'group_by': 'place'}).status_code == 401


def pages(api, path, size, **params):
    rows = []
    while True:
        page = get(api, path, limit=size, offset=len(rows), **params)
        rows += page
        if len(page) < size:
            return rows


def runs(rows, key):
    """The groups a list shows, in order, with the number of items under each. A group that appears twice shows twice."""
    found = []
    for row in rows:
        if found and found[-1][0] == key(row):
            found[-1][1] += 1
        else:
            found.append([key(row), 1])
    return [tuple(run) for run in found]


@pytest.mark.parametrize('kind', ['comic', 'record', 'movie'])
@pytest.mark.parametrize('sort', [None, 'recent', 'title', 'artist'])
def test_items_follow_their_headings_across_pages(client, kind, sort):
    api, connection = client
    if sort == 'artist' and kind != 'record':
        assert api.get(INV, params={'collection_type': kind, 'group_order': 'type', 'sort': sort}).status_code == 422
        return
    names = ['alpha', 'Alpha', 'ALPHA', ' alpha ', 'Émile', 'eagle', '#7', 'Zulu', None]
    for number in range(36):
        name = names[number * 5 % len(names)]
        ident = add(api, name if kind != 'record' and name else f'Item {number:02}', None, kind,
                    **({'record_details': {'artist': name}} if kind == 'record' and name else {}),
                    **({'comic_details': {'issue_number': str(number)}} if kind == 'comic' else {}))
        if kind != 'record' and not name:
            connection.execute(text("UPDATE owned_copies SET provisional_title=NULL, description='Only a note' WHERE id=:id"), {'id': ident})

    def key(row):
        value = row['record_details'].get('artist') if kind == 'record' else row['title']
        return (value or '').strip(' ') or None
    params = {'collection_type': kind, 'group_order': 'type', **({'sort': sort} if sort else {})}
    whole = get(api, INV, limit=100, **params)
    assert pages(api, INV, 7, **params) == whole and len({row['id'] for row in whole}) == 36
    headings = [(g['value'], g['copy_count']) for g in pages(api, GROUPS, 3, collection_type=kind)]
    assert runs(whole, key) == headings
    assert headings[-1][0] is None
    for value, _ in headings:
        inside = [row['id'] for row in whole if key(row) == value]
        assert ids(api, collection_type=kind, group=value or '', **({'sort': sort} if sort else {})) == inside


@pytest.mark.parametrize('sort', [None, 'recent', 'title'])
def test_places_as_groups_agree_with_the_list_and_tell_equal_names_apart(client, sort):
    api, connection = client
    study, shelf, box, attic = house(api)
    twin = place(api, 'Box', attic)
    lower = place(api, 'attic')
    empty = place(api, 'Empty')
    where = [study, box, twin, None, lower, attic, box]
    placed = [add(api, f'Item {number % 9}', where[number % len(where)]) for number in range(35)]
    remove(connection, placed[1])
    order = {'group_order': 'place', **({'sort': sort} if sort else {})}
    whole = get(api, INV, limit=100, **order)
    assert pages(api, INV, 6, **order) == whole and len({row['id'] for row in whole}) == 34
    headings = pages(api, GROUPS, 2, group_by='place')
    assert runs(whole, lambda row: row['storage_location_id']) == [(g['storage_location_id'], g['copy_count']) for g in headings]
    assert empty['id'] not in {g['storage_location_id'] for g in headings}
    assert headings[-1] == {'storage_location_id': None, 'label': None, 'path': [], 'copy_count': 5}
    paths = {g['storage_location_id']: g['path'] for g in headings}
    assert paths[box['id']] == ['Study', 'Shelf', 'Box'] and paths[twin['id']] == ['Attic', 'Box'] and paths[study['id']] == ['Study']
    # Each heading counts the exact place, also when the filter reaches further in.
    nested = {'storage_location_id': study['id'], 'include_nested': True}
    inside = get(api, GROUPS, group_by='place', **nested)
    assert {g['storage_location_id']: g['copy_count'] for g in inside} == {study['id']: 5, box['id']: 9}
    for group in inside:
        assert len(ids(api, storage_location_id=group['storage_location_id'])) == group['copy_count']
    assert [g['storage_location_id'] for g in get(api, GROUPS, group_by='place', unassigned=True)] == [None]


def test_more_than_a_hundred_places_page_with_two_reads_each(client):
    api, connection = client
    room = place(api, 'Room')
    connection.execute(text("""INSERT INTO storage_locations (id,name,parent_id)
        SELECT gen_random_uuid(),'Box '||lpad(n::text,3,'0'),:room FROM generate_series(1,130) n"""), {'room': room['id']})
    connection.execute(text("""INSERT INTO owned_copies (id,provisional_title,storage_location_id)
        SELECT gen_random_uuid(),'Synthetic',id FROM storage_locations WHERE parent_id=:room"""), {'room': room['id']})
    statements = []

    def record(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith(('SELECT', 'WITH')):
            statements.append(statement)
    event.listen(connection.engine, 'before_cursor_execute', record)
    try:
        first = get(api, GROUPS, group_by='place', limit=100)
        assert len(statements) == 2, statements
        statements.clear()
        get(api, INV, storage_location_id=room['id'], include_nested=True, limit=100)
        assert sum('owned_copies' in statement and 'RECURSIVE' in statement for statement in statements) == 1
        assert len(statements) <= 3, statements
    finally:
        event.remove(connection.engine, 'before_cursor_execute', record)
    rest = get(api, GROUPS, group_by='place', limit=100, offset=100)
    assert [g['label'] for g in first + rest] == [f'Box {n:03}' for n in range(1, 131)]
    assert all(g['path'] == ['Room', g['label']] for g in first + rest)


def test_import_and_custom_scopes_count_the_same_items_as_the_list(client):
    api, connection = client
    study, _, box, _ = house(api)
    goal = activate(api)['id']
    figure = custom(api, goal, 'Figure')['id']
    inside, outside = add(api, 'Imported', box), add(api, 'Not imported', box)
    batch = str(uuid.uuid4())
    connection.execute(text("""INSERT INTO import_batches (id,source,sha256,parser_version,row_count,copy_count)
        VALUES (:batch,'clz',:hash,1,1,1)"""), {'batch': batch, 'hash': 'a' * 64})
    connection.execute(text("""INSERT INTO import_copies (owned_copy_id,batch_id,row_number,copy_number,source_row)
        VALUES (:copy,:batch,2,1,'{}')"""), {'copy': inside, 'batch': batch})
    assert ids(api, import_batch_id=batch) == [inside]
    assert get(api, GROUPS, import_batch_id=batch, split_custom=True) == [
        {'collection_type': 'comic', 'value': None, 'label': 'Comics', 'copy_count': 1}]
    assert [g['value'] for g in get(api, GROUPS, import_batch_id=batch, collection_type='comic')] == ['Imported']
    assert [g['copy_count'] for g in get(api, GROUPS, import_batch_id=batch, group_by='place')] == [1]
    assert [g['storage_location_id'] for g in get(api, GROUPS, custom_collection_id=goal, group_by='place')] == [None]
    assert get(api, GROUPS, collection_type='other', exclude_custom=True, group_by='place') == []
    assert figure and outside and study
