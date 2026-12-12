from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Kind = Literal["opening", "in", "out"]


class CashMovementCreate(BaseModel):
    kind: Kind
    category: str = Field(default="", max_length=40)
    amount: int = Field(ge=0)
    note: str | None = Field(default=None, max_length=500)
    staff_id: int | None = None


class CashMovementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: str
    category: str
    amount: int
    note: str | None
    staff_id: int | None
    created_at: datetime
