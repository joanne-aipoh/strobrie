from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import menu_models
from ..database import get_db

# Staff-only; under /api/pos so nginx keeps it off the public hostnames.
admin_router = APIRouter(prefix="/api/pos/menu-picks", tags=["menu"])


class MenuPickIn(BaseModel):
    items: dict = {}


@admin_router.get("")
def get_picks(db: Session = Depends(get_db)):
    """All saved sorter state, as { section: {itemId: {...fields}} }."""
    return {row.section: (row.data or {}) for row in db.query(menu_models.MenuPick).all()}


@admin_router.put("/{section}")
def put_picks(section: str, payload: MenuPickIn, db: Session = Depends(get_db)):
    """Replace one section's saved items map (upsert)."""
    row = db.get(menu_models.MenuPick, section)
    if row:
        row.data = payload.items
    else:
        db.add(menu_models.MenuPick(section=section, data=payload.items))
    db.commit()
    return {"ok": True}
