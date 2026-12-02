from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


# --- public availability ---------------------------------------------------
class SlotOut(BaseModel):
    time: str  # "10:00"
    label: str  # "10:00 AM"
    public_remaining: int
    public_available: bool
    private_available: bool


class DayOut(BaseModel):
    date: date
    label: str  # "Tue 10 Nov"
    slots: list[SlotOut]


# --- booking ---------------------------------------------------------------
class BookRequest(BaseModel):
    date: date
    time_slot: str
    session_type: Literal["public", "private"]
    seats: int = Field(default=1, ge=1, le=6)
    customer_name: str = Field(min_length=1, max_length=120)
    customer_email: EmailStr
    customer_phone: str = Field(min_length=3, max_length=30)
    glaze: bool = False
    callback_url: str | None = None


class CheckoutResponse(BaseModel):
    reference: str
    authorization_url: str


class BookingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    date: date
    time_slot: str
    session_type: str
    seats: int
    customer_name: str
    customer_email: str
    customer_phone: str
    amount: int
    glaze: bool = False
    paid: bool
    created_at: datetime
    pots_ready_at: datetime | None = None
    attendance: str | None = None


# --- courses (multi-week) --------------------------------------------------
class CourseBookRequest(BaseModel):
    course_type: Literal["4week", "8week"]
    time_slot: str
    start_date: date
    customer_name: str = Field(min_length=1, max_length=120)
    customer_email: EmailStr
    customer_phone: str = Field(min_length=3, max_length=30)
    callback_url: str | None = None


class CourseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    course_type: str
    weeks: int
    sessions: int
    time_slot: str
    start_date: date
    customer_name: str
    customer_email: str
    customer_phone: str
    amount: int
    paid: bool
    created_at: datetime


class CourseInfoOut(BaseModel):
    """Static course details for the public page."""

    course_type: str
    name: str
    weeks: int
    sessions: int
    price: int
    time_slots: list[str]


# --- private "different time" request --------------------------------------
class PrivateRequestCreate(BaseModel):
    customer_name: str = Field(min_length=1, max_length=120)
    customer_email: EmailStr
    customer_phone: str = Field(min_length=3, max_length=30)
    preferred: str = Field(min_length=1, max_length=200)
    message: str | None = Field(default=None, max_length=1000)


class RequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    customer_name: str
    customer_email: str
    customer_phone: str
    preferred: str
    message: str | None
    status: str
    created_at: datetime


# --- admin -----------------------------------------------------------------
class BlockRequest(BaseModel):
    date: date
    time_slot: str
    blocked: bool  # true = disable the slot, false = re-enable
    reason: str | None = Field(default=None, max_length=200)


class RescheduleRequest(BaseModel):
    """Staff move a paid booking to a different date/slot."""

    date: date
    time_slot: str


class AttendanceUpdate(BaseModel):
    attendance: Literal["show", "no_show"] | None = None


class WalkinBookingCreate(BaseModel):
    """Staff record a pottery session paid in person at the café."""

    date: date
    time_slot: str
    session_type: Literal["public", "private"]
    # Public is capacity-checked to 6 in the router; a private booking takes
    # the whole slot so its seat count is just the recorded group size.
    seats: int = Field(default=1, ge=1, le=12)
    customer_name: str = Field(min_length=1, max_length=120)
    customer_phone: str = Field(default="", max_length=30)
    customer_email: str = Field(default="", max_length=200)
    amount: int = Field(ge=0)
    glaze: bool = False


class AdminSlotOut(BaseModel):
    date: date
    label: str
    time: str
    time_label: str
    blocked: bool
    public_seats: int  # seats booked (public)
    private_booked: bool
    bookings: list[BookingOut]
