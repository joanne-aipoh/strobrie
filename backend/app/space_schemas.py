from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class SpaceBookingBase(BaseModel):
    date: date
    client_name: str = Field(default="", max_length=160)
    phone: str = Field(default="", max_length=40)
    event_type: str = Field(default="", max_length=120)
    space: str = Field(default="", max_length=60)
    hfia_approved: Literal["na", "pending", "approved"] = "na"
    guest_count: int | None = Field(default=None, ge=0)
    start_time: str | None = Field(default=None, max_length=5)
    end_time: str | None = Field(default=None, max_length=5)
    space_fee: int = Field(default=0, ge=0)
    deposit_paid: int = Field(default=0, ge=0)
    status: Literal["inquired", "invoice_sent", "deposited", "paid", "free"] = "inquired"
    notes: str | None = Field(default=None, max_length=2000)


class SpaceBookingCreate(SpaceBookingBase):
    pass


class SpaceBookingUpdate(SpaceBookingBase):
    pass


class SpaceBookingOut(SpaceBookingBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    balance_due: int = 0
    created_at: datetime

    @classmethod
    def from_model(cls, m) -> "SpaceBookingOut":
        out = cls.model_validate(m)
        # Paid in full or a free event → nothing outstanding, regardless of the
        # deposit figure recorded. Otherwise it's fee minus whatever's paid.
        if m.status in ("paid", "free"):
            out.balance_due = 0
        else:
            out.balance_due = max((m.space_fee or 0) - (m.deposit_paid or 0), 0)
        return out
