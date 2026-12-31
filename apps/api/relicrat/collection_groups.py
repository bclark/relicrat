"""Whole-result group counts with bounded, alphabetically paginated summaries."""
from typing import Literal
from uuid import UUID
from fastapi import APIRouter,Depends,Query
from sqlalchemy import case,func,select
from sqlalchemy.orm import Session
from relicrat.database import get_db
from relicrat.inventory_queries import copies_query,group_value,place_order
from relicrat.models import OwnedCopy,CustomCollection,StorageLocation
from relicrat.collection_types import COLLECTION_TYPES

router=APIRouter(prefix='/api/v1/collection-groups',tags=['inventory'])


def place_groups(db,stmt,limit,offset):
    """Items counted by the exact place each one is in. A null place holds the items without one."""
    place=OwnedCopy.storage_location_id
    rows=db.execute(stmt.outerjoin(StorageLocation,place==StorageLocation.id)
        .with_only_columns(place,StorageLocation.name,func.count(OwnedCopy.id))
        .group_by(place,StorageLocation.name).order_by(*place_order(StorageLocation.name,place)).limit(limit).offset(offset)).all()
    # One more read for every ancestor of this page. UNION ends it if stored parents form a cycle.
    above=select(StorageLocation.id,StorageLocation.parent_id,StorageLocation.name).where(
        StorageLocation.id.in_([ident for ident,_,_ in rows if ident])).cte('above',recursive=True)
    above=above.union(select(StorageLocation.id,StorageLocation.parent_id,StorageLocation.name).where(StorageLocation.id==above.c.parent_id))
    parents={ident:(parent,name) for ident,parent,name in db.execute(select(above))}
    def path(ident):
        names,seen=[],set()
        while ident in parents and ident not in seen:
            seen.add(ident);ident,name=parents[ident];names.append(name)
        return names[::-1]
    return [{'storage_location_id':ident,'label':name,'path':path(ident),'copy_count':count} for ident,name,count in rows]


@router.get('')
def groups(q: str|None=Query(default=None,max_length=200,pattern=r'^[^\x00]*$'),
           collection_type: Literal['other','record','comic','movie','game']|None=Query(default=None),
           storage_location_id: UUID|None=Query(default=None),unassigned: bool=Query(default=False),
           limit: int=Query(default=20,ge=1,le=100),offset: int=Query(default=0,ge=0),
           split_custom: bool=Query(default=False),include_nested: bool=Query(default=False),
           group_by: Literal['place']|None=Query(default=None),import_batch_id: UUID|None=Query(default=None),
           custom_collection_id: UUID|None=Query(default=None),exclude_custom: bool=Query(default=False),
           db: Session=Depends(get_db)):
    stmt=copies_query(q,collection_type,storage_location_id,unassigned,custom_collection_id=custom_collection_id,
                      exclude_custom=exclude_custom,include_nested=include_nested,import_batch_id=import_batch_id)
    if group_by=='place':return place_groups(db,stmt,limit,offset)
    if collection_type or not split_custom:
        value=group_value(collection_type) if collection_type else OwnedCopy.collection_type
        label=value if collection_type else case({k:v.plural_label for k,v in COLLECTION_TYPES.items()},value=OwnedCopy.collection_type)
        stmt=stmt.with_only_columns(value.label('value'),func.count(OwnedCopy.id).label('count')).group_by(value)
        stmt=stmt.order_by(func.lower(label).asc().nulls_last(),value.asc().nulls_last()).limit(limit).offset(offset)
        return [{'collection_type':collection_type or v,'value':v if collection_type else None,
                 'label':(v if v is not None else COLLECTION_TYPES[collection_type].grouping.unknown_label) if collection_type else COLLECTION_TYPES[v].plural_label,
                 'copy_count':count} for v,count in db.execute(stmt)]
    # A goal collection is keyed by UUID, even when names coincide. It is not a new built-in type.
    label=case((OwnedCopy.custom_collection_id.is_not(None),CustomCollection.proposal['collection']['name'].astext),
               else_=case({k:v.plural_label for k,v in COLLECTION_TYPES.items()},value=OwnedCopy.collection_type))
    stmt=stmt.outerjoin(CustomCollection,OwnedCopy.custom_collection_id==CustomCollection.id).with_only_columns(
        OwnedCopy.collection_type,OwnedCopy.custom_collection_id,label.label('label'),func.count(OwnedCopy.id))
    stmt=stmt.group_by(OwnedCopy.collection_type,OwnedCopy.custom_collection_id,label).order_by(
        func.lower(label),label,OwnedCopy.custom_collection_id.asc().nulls_first(),OwnedCopy.collection_type).limit(limit).offset(offset)
    return [dict({'collection_type':kind,'value':None,'label':name,'copy_count':count},
                 **({'custom_collection_id':str(cid)} if cid else {})) for kind,cid,name,count in db.execute(stmt)]
