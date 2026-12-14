from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import market_models, market_schemas
from ..database import get_db

# Staff-only; under /api/pos so nginx keeps it off the public hostnames.
admin_router = APIRouter(prefix="/api/pos/market", tags=["market"])


@admin_router.get("/items", response_model=list[market_schemas.MarketItemOut])
def list_items(db: Session = Depends(get_db)):
    return (
        db.query(market_models.MarketItem)
        .order_by(market_models.MarketItem.category, market_models.MarketItem.name)
        .all()
    )


@admin_router.post("/items", response_model=market_schemas.MarketItemOut, status_code=201)
def create_item(payload: market_schemas.MarketItemCreate, db: Session = Depends(get_db)):
    item = market_models.MarketItem(**payload.model_dump())
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@admin_router.patch("/items/{item_id}", response_model=market_schemas.MarketItemOut)
def update_item(item_id: int, payload: market_schemas.MarketItemUpdate, db: Session = Depends(get_db)):
    item = db.get(market_models.MarketItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(item, key, value)
    db.commit()
    db.refresh(item)
    return item


@admin_router.delete("/items/{item_id}", status_code=204)
def delete_item(item_id: int, db: Session = Depends(get_db)):
    item = db.get(market_models.MarketItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    db.delete(item)
    db.commit()
