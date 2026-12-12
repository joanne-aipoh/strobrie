from datetime import date as date_cls
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import requisition_models, requisition_schemas
from ..database import get_db

# Staff-only; under /api/pos so nginx keeps it off the public hostnames.
admin_router = APIRouter(prefix="/api/pos/requisitions", tags=["requisitions"])


@admin_router.get("", response_model=list[requisition_schemas.RequisitionOut])
def list_requisitions(db: Session = Depends(get_db)):
    return (
        db.query(requisition_models.Requisition)
        .order_by(requisition_models.Requisition.date.desc(), requisition_models.Requisition.id.desc())
        .all()
    )


@admin_router.post("", response_model=requisition_schemas.RequisitionOut, status_code=201)
def create_requisition(payload: requisition_schemas.RequisitionCreate, db: Session = Depends(get_db)):
    req = requisition_models.Requisition(**payload.model_dump())
    db.add(req)
    db.commit()
    db.refresh(req)
    return req


@admin_router.patch("/{req_id}", response_model=requisition_schemas.RequisitionOut)
def update_requisition(req_id: int, payload: requisition_schemas.RequisitionUpdate, db: Session = Depends(get_db)):
    req = db.get(requisition_models.Requisition, req_id)
    if not req:
        raise HTTPException(status_code=404, detail="Requisition not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(req, field, value)
    req.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(req)
    return req


@admin_router.patch("/{req_id}/status", response_model=requisition_schemas.RequisitionOut)
def set_status(req_id: int, payload: requisition_schemas.RequisitionStatusUpdate, db: Session = Depends(get_db)):
    """Set the payment status (not_paid / pending / debit_pending / paid)."""
    req = db.get(requisition_models.Requisition, req_id)
    if not req:
        raise HTTPException(status_code=404, detail="Requisition not found")
    req.status = payload.status
    if payload.staff_id is not None:
        req.approved_by_staff_id = payload.staff_id
    if payload.status == "paid":
        if payload.paid_from:
            req.paid_from = payload.paid_from
        req.paid_date = payload.paid_date or req.paid_date or date_cls.today()
    req.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(req)
    return req


@admin_router.delete("/{req_id}", status_code=204)
def delete_requisition(req_id: int, db: Session = Depends(get_db)):
    req = db.get(requisition_models.Requisition, req_id)
    if not req:
        raise HTTPException(status_code=404, detail="Requisition not found")
    db.delete(req)
    db.commit()
