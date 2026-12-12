from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import cash_models, cash_schemas
from ..database import get_db

# Staff-only; under /api/pos so nginx keeps it off the public hostnames.
admin_router = APIRouter(prefix="/api/pos/cash", tags=["cash"])


@admin_router.get("/movements", response_model=list[cash_schemas.CashMovementOut])
def list_movements(db: Session = Depends(get_db)):
    return (
        db.query(cash_models.CashMovement)
        .order_by(cash_models.CashMovement.created_at.desc(), cash_models.CashMovement.id.desc())
        .all()
    )


@admin_router.post("/movements", response_model=cash_schemas.CashMovementOut, status_code=201)
def create_movement(payload: cash_schemas.CashMovementCreate, db: Session = Depends(get_db)):
    mv = cash_models.CashMovement(**payload.model_dump())
    db.add(mv)
    db.commit()
    db.refresh(mv)
    return mv


@admin_router.delete("/movements/{mv_id}", status_code=204)
def delete_movement(mv_id: int, db: Session = Depends(get_db)):
    mv = db.get(cash_models.CashMovement, mv_id)
    if not mv:
        raise HTTPException(status_code=404, detail="Cash movement not found")
    db.delete(mv)
    db.commit()
