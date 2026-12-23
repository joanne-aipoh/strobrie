import os

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from . import cash_models, market_models, menu_models, models, pos_models, pottery_models, requisition_models, shop_models, space_models
from .database import Base, engine
from .routers import (
    bookings,
    cash,
    contact,
    events,
    events_public,
    market,
    menu,
    pos_customers,
    pos_events,
    pos_inventory,
    pos_sales,
    pos_staff,
    pos_tabs,
    pos_waste,
    pottery,
    requisitions,
    shop_orders,
    shop_products,
    space_bookings,
)

load_dotenv()

Base.metadata.create_all(bind=engine)

# Lightweight additive migrations — create_all() adds missing tables but never
# new columns to existing ones. These are idempotent (ADD COLUMN IF NOT EXISTS),
# so they run harmlessly on every startup and keep the schema in step with the
# models without a separate migration step.
with engine.begin() as _conn:
    _conn.execute(text("ALTER TABLE staff ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true"))

app = FastAPI(title="Strobrie API")

origins = os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

UPLOADS_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "uploads")
os.makedirs(os.path.join(UPLOADS_DIR, "products"), exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOADS_DIR), name="uploads")

app.include_router(events.router)
app.include_router(contact.router)
app.include_router(bookings.router)
app.include_router(bookings.admin_router)
app.include_router(pos_staff.router)
app.include_router(pos_sales.router)
app.include_router(pos_tabs.router)
app.include_router(pos_customers.router)
app.include_router(pos_waste.router)
app.include_router(pos_inventory.router)
app.include_router(pos_events.router)
app.include_router(events_public.router)
app.include_router(pottery.public_router)
app.include_router(pottery.admin_router)
app.include_router(space_bookings.admin_router)
app.include_router(requisitions.admin_router)
app.include_router(cash.admin_router)
app.include_router(market.admin_router)
app.include_router(menu.admin_router)
app.include_router(shop_products.router)
app.include_router(shop_orders.router)


@app.get("/api/health")
def health_check():
    return {"status": "ok"}
