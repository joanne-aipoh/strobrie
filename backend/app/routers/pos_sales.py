from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import pos_models, pos_schemas, pos_stock
from ..database import get_db

router = APIRouter(prefix="/api/pos/sales", tags=["pos-sales"])

# Earn rate: 1 point per ₦200 spent = 0.5%. Redeem rate: each point is worth
# ₦1 off — points are just money, tracked as whole naira.
NAIRA_PER_POINT_EARNED = 50  # ₦50 spent = 1 point (~2% back at 1 pt = ₦1)
NAIRA_PER_POINT_REDEEM = 1
MIN_REDEEM_POINTS = 3000  # customers can only start redeeming once they reach this
# Delivery is outsourced (not café revenue), so it doesn't earn loyalty points.
DELIVERY_CATEGORY = "Delivery"


@router.get("", response_model=list[pos_schemas.SaleOut])
def list_sales(db: Session = Depends(get_db)):
    stmt = (
        select(pos_models.Sale)
        .options(selectinload(pos_models.Sale.items))
        .order_by(pos_models.Sale.timestamp.desc())
    )
    return db.scalars(stmt).all()


def build_sale(
    db: Session,
    staff: pos_models.Staff,
    customer: pos_models.LoyaltyCustomer | None,
    items,
    payment_method: str,
    redeem_points: int,
    deductions: dict,
    discount_percent: int = 0,
) -> pos_models.Sale:
    """Turn priced lines into a recorded Sale, applying a manual % discount
    then loyalty.

    Stock is *not* touched here — the caller has already moved it (a walk-in
    sale moves it now, a tab moved it when it was opened), and `deductions` is
    what was moved, carried onto the sale so a void can put it back.
    """
    subtotal = sum(line.price * line.qty for line in items)
    delivery_amount = sum(line.price * line.qty for line in items if (line.category or "") == DELIVERY_CATEGORY)
    # Manual % discount — off food/drink only, never the outsourced delivery fee.
    pct = max(0, min(100, discount_percent or 0))
    manual_discount = round((subtotal - delivery_amount) * pct / 100)
    points_redeemed = 0
    loyalty_discount = 0
    # Redemption only unlocks once the customer has reached the minimum balance.
    if customer is not None and customer.points >= MIN_REDEEM_POINTS:
        points_redeemed = max(0, min(redeem_points, customer.points))
        loyalty_discount = min(points_redeemed * NAIRA_PER_POINT_REDEEM, subtotal - manual_discount)
    discount = manual_discount + loyalty_discount
    total = subtotal - discount
    # Earn on the eligible spend only — delivery and discounts excluded.
    points_earned = max(0, (subtotal - delivery_amount) - discount) // NAIRA_PER_POINT_EARNED

    sale = pos_models.Sale(
        staff_id=staff.id,
        payment_method=payment_method,
        subtotal=subtotal,
        discount=discount,
        total=total,
        customer_id=customer.id if customer else None,
        points_redeemed=points_redeemed,
        points_earned=points_earned,
        ingredient_deductions=deductions,
    )
    sale.items = [
        pos_models.SaleItem(
            name=line.name, category=line.category, qty=line.qty, price=line.price, menu_item_id=line.menu_item_id
        )
        for line in items
    ]
    db.add(sale)

    if customer is not None:
        customer.points = customer.points - points_redeemed + points_earned
        customer.total_spent += total
        customer.visits += 1

    return sale


@router.post("", response_model=pos_schemas.SaleOut, status_code=201)
def charge(payload: pos_schemas.ChargeRequest, db: Session = Depends(get_db)):
    # Idempotent re-sync: a sale rung up offline carries a device-generated id.
    # If we've already recorded it, return that record instead of duplicating it,
    # so retrying a sync (or a flaky connection) can't double-charge the books.
    if payload.client_uuid is not None:
        existing = db.scalar(
            select(pos_models.Sale).where(pos_models.Sale.client_uuid == payload.client_uuid)
        )
        if existing is not None:
            return existing

    staff = db.get(pos_models.Staff, payload.staff_id)
    if staff is None:
        raise HTTPException(status_code=404, detail="Staff member not found")

    customer = None
    if payload.customer_id is not None:
        customer = db.get(pos_models.LoyaltyCustomer, payload.customer_id)
        if customer is None:
            # An offline sale's customer may have been removed meanwhile; don't
            # lose the sale over it — just record it without the loyalty link.
            if payload.offline:
                customer = None
            else:
                raise HTTPException(status_code=404, detail="Customer not found")

    # Offline sales never redeem points (the device couldn't verify the live
    # balance) and are recorded even if stock has since run short.
    if payload.offline:
        redeem_points = 0
        deductions = pos_stock.take_stock_force(db, payload.items)
    else:
        redeem_points = payload.redeem_points
        deductions = pos_stock.take_stock(db, payload.items)

    sale = build_sale(
        db, staff, customer, payload.items, payload.payment_method, redeem_points, deductions,
        discount_percent=payload.discount_percent,
    )
    sale.offline = payload.offline
    sale.client_uuid = payload.client_uuid
    if payload.client_timestamp is not None:
        sale.timestamp = payload.client_timestamp
    db.commit()
    db.refresh(sale)
    return sale


@router.post("/{sale_id}/void", response_model=pos_schemas.SaleOut)
def void_sale(sale_id: int, payload: pos_schemas.VoidRequest, db: Session = Depends(get_db)):
    sale = db.get(pos_models.Sale, sale_id)
    if sale is None:
        raise HTTPException(status_code=404, detail="Sale not found")
    if sale.voided:
        raise HTTPException(status_code=400, detail="Sale is already voided")
    staff = db.get(pos_models.Staff, payload.staff_id)
    if staff is None:
        raise HTTPException(status_code=404, detail="Staff member not found")

    sale.voided = True
    sale.voided_by_id = staff.id
    sale.voided_at = datetime.now(timezone.utc)

    pos_stock.return_stock(db, sale.items, sale.ingredient_deductions)

    if sale.customer_id is not None:
        customer = db.get(pos_models.LoyaltyCustomer, sale.customer_id)
        if customer:
            customer.points = customer.points - sale.points_earned + sale.points_redeemed
            customer.total_spent = max(0, customer.total_spent - sale.total)
            customer.visits = max(0, customer.visits - 1)

    db.commit()
    db.refresh(sale)
    return sale
