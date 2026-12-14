from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Status = Literal["not_paid", "pending", "debit_pending", "paid"]


class RequisitionBase(BaseModel):
    date: date
    requested_by: str = Field(default="", max_length=80)
    vendor_name: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=2000)
    unit_price: int = Field(default=0, ge=0)
    units: int = Field(default=1, ge=1)
    total_price: int = Field(default=0, ge=0)
    paid_from: str = Field(default="", max_length=40)
    paid_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)
    source_list: str | None = Field(default=None, max_length=16)


class RequisitionCreate(RequisitionBase):
    raised_by_staff_id: int | None = None


class RequisitionUpdate(RequisitionBase):
    pass


class RequisitionStatusUpdate(BaseModel):
    status: Status
    staff_id: int | None = None  # who approved / actioned it
    paid_from: str | None = Field(default=None, max_length=40)
    paid_date: date | None = None


class RequisitionOut(RequisitionBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: str  # plain str on output so a legacy value never 500s the list
    raised_by_staff_id: int | None
    approved_by_staff_id: int | None
    created_at: datetime
    updated_at: datetime | None
