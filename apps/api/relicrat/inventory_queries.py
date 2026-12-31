"""Read-only browsing groups and filters; never establish catalog identity."""
from fastapi import HTTPException
from sqlalchemy import Text,Numeric,cast,func,or_,select
from relicrat.models import OwnedCopy,CatalogItem,ImportCopy,Release,StorageLocation
from relicrat.collection_types import COLLECTION_TYPES


def group_value(collection_type):
    config=COLLECTION_TYPES[collection_type].grouping
    if config is None:raise HTTPException(422,'This collection type has no configured groups')
    field={'artist':OwnedCopy.record_details['artist'].astext,'title':OwnedCopy.provisional_title}[config.field]
    return func.nullif(func.btrim(field),'')


def locations_inside(location_id):
    """A location and everything nested in it. UNION drops repeats, so a stored cycle still ends."""
    inside=select(StorageLocation.id).where(StorageLocation.id==location_id).cte('inside',recursive=True)
    inside=inside.union(select(StorageLocation.id).where(StorageLocation.parent_id==inside.c.id))
    return select(inside.c.id)


def copies_query(q=None,collection_type=None,storage_location_id=None,unassigned=False,group=None,*,custom_collection_id=None,exclude_custom=False,include_nested=False,import_batch_id=None):
    if storage_location_id is not None and unassigned:
        raise HTTPException(422,'Choose a storage location or unassigned copies, not both')
    if include_nested and storage_location_id is None:
        raise HTTPException(422,'Choose a storage location before including the locations inside it')
    if group is not None and collection_type not in ('comic','record','movie'):
        raise HTTPException(422,'Choose Albums, Comics or Movies before filtering a group')
    if custom_collection_id is not None and exclude_custom:
        raise HTTPException(422,'Choose a custom collection or exclude custom collections, not both')
    stmt=select(OwnedCopy).where(OwnedCopy.deleted_at.is_(None))
    if custom_collection_id is not None:stmt=stmt.where(OwnedCopy.custom_collection_id==custom_collection_id)
    if exclude_custom:stmt=stmt.where(OwnedCopy.custom_collection_id.is_(None))
    if collection_type is not None:stmt=stmt.where(OwnedCopy.collection_type==collection_type)
    if storage_location_id is not None:
        # Without include_nested this stays an exact match: location pages, moves and checks rely on it.
        stmt=stmt.where(OwnedCopy.storage_location_id.in_(locations_inside(storage_location_id)) if include_nested
                        else OwnedCopy.storage_location_id==storage_location_id)
    if unassigned:stmt=stmt.where(OwnedCopy.storage_location_id.is_(None))
    if import_batch_id is not None:
        stmt=stmt.where(OwnedCopy.id.in_(select(ImportCopy.owned_copy_id).where(ImportCopy.batch_id==import_batch_id)))
    if group is not None:
        value=group_value(collection_type)
        stmt=stmt.where(value==group if group else value.is_(None))
    if q and (term:=q.strip()):
        stmt=stmt.outerjoin(CatalogItem,OwnedCopy.catalog_item_id==CatalogItem.id).outerjoin(Release,OwnedCopy.release_id==Release.id).where(or_(
            OwnedCopy.provisional_title.icontains(term,autoescape=True),
            OwnedCopy.description.icontains(term,autoescape=True),
            cast(OwnedCopy.custom_details,Text).icontains(term,autoescape=True),
            OwnedCopy.barcode['value'].astext.icontains(term,autoescape=True),
            OwnedCopy.record_details['artist'].astext.icontains(term,autoescape=True),
            OwnedCopy.record_details['format'].astext.icontains(term,autoescape=True),
            OwnedCopy.comic_details['issue_number'].astext.icontains(term,autoescape=True),
            OwnedCopy.comic_details['publisher'].astext.icontains(term,autoescape=True),
            OwnedCopy.movie_details['media_format'].astext.icontains(term,autoescape=True),
            OwnedCopy.movie_details['studio'].astext.icontains(term,autoescape=True),
            OwnedCopy.edition_label.icontains(term,autoescape=True),
            CatalogItem.canonical_name.icontains(term,autoescape=True),
            Release.name.icontains(term,autoescape=True)))
    return stmt


def place_order(name, location_id):
    """One order for places, shared by their headings and by the items under them."""
    return (func.lower(name).asc().nulls_last(), name.asc().nulls_last(), location_id.asc().nulls_last())


def grouped_order(stmt, group_order, collection_type, sort=None):
    """Sort whole groups first, in the order collection-groups lists them, then the items inside each."""
    if group_order == 'place':
        return stmt.outerjoin(StorageLocation, OwnedCopy.storage_location_id == StorageLocation.id).order_by(
            *place_order(StorageLocation.name, OwnedCopy.storage_location_id), *copy_order(collection_type, None, sort))
    if collection_type not in ('comic', 'record', 'movie'):
        raise HTTPException(422, 'Choose Albums, Comics or Movies before ordering by group')
    value = group_value(collection_type)
    # Any group name selects the order used inside an open group.
    return stmt.order_by(func.lower(value).asc().nulls_last(), value.asc().nulls_last(),
                         *copy_order(collection_type, '' if sort is None else None, sort))


def copy_order(collection_type, group, sort=None):
    title = func.nullif(func.btrim(OwnedCopy.provisional_title), '')
    title_order = (func.lower(title).asc().nulls_last(), title.asc().nulls_last())
    order = COLLECTION_TYPES[collection_type].grouping.order if group is not None and collection_type else None

    def issue_order():
        issue = func.nullif(func.btrim(OwnedCopy.comic_details['issue_number'].astext), '')
        prefix = cast(func.substring(func.ltrim(issue, '#'), '^[0-9]+'), Numeric)
        return (prefix.asc().nulls_last(), func.lower(issue).asc().nulls_last(), issue.asc().nulls_last())

    if sort == 'artist':
        if collection_type != 'record':
            raise HTTPException(422, 'Choose Albums before sorting by artist')
        artist = group_value('record')
        return (func.lower(artist).asc().nulls_last(), artist.asc().nulls_last(), *title_order, OwnedCopy.id)
    if sort == 'title':
        return (*title_order, *(issue_order() if collection_type == 'comic' else ()), OwnedCopy.id)
    if sort is None and order == 'title':
        return (func.lower(OwnedCopy.provisional_title).asc().nulls_last(),
                OwnedCopy.provisional_title.asc().nulls_last(), OwnedCopy.id)
    if sort is None and order == 'issue_number':
        return (*issue_order(), OwnedCopy.id)
    return (OwnedCopy.created_at.desc(), OwnedCopy.id.desc())
