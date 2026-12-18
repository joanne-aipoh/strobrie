from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Status = Literal["in_stock", "needed"]
# Which list an item belongs to: the general weekly market list, plus standing
# vendors. ("tuesday"/"thursday" are legacy keys, merged into "general".)
MarketDay = Literal["general", "tuesday", "thursday", "farmfrost", "rosla", "ejor"]


class MarketItemCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    unit: str = Field(default="", max_length=30)
    category: str = Field(default="", max_length=40)
    price: int = Field(default=0, ge=0)
    status: Status = "in_stock"
    market_day: MarketDay = "general"
    qty: float = Field(default=1, ge=0)
    paid: bool = False


class MarketItemUpdate(BaseModel):
    """Partial update — any field may be sent on its own (e.g. just status)."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    unit: str | None = Field(default=None, max_length=30)
    category: str | None = Field(default=None, max_length=40)
    price: int | None = Field(default=None, ge=0)
    status: Status | None = None
    market_day: MarketDay | None = None
    qty: float | None = Field(default=None, ge=0)
    paid: bool | None = None


class MarketItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    unit: str
    category: str
    price: int
    status: str
    market_day: str
    qty: float
    paid: bool
    created_at: datetime
