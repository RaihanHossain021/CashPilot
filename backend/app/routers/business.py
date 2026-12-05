import datetime as dt
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import get_current_business, get_current_user
from app.db import get_db
from app.models import AlertEmailSubscription, Business, Customer, Product, Supplier, User
from app.schemas import (
    AlertEmailPreference,
    BusinessCreate,
    BusinessOut,
    BusinessUpdate,
    OpeningStockCreate,
    StarterCatalogResponse,
)
from app.services import ledger

router = APIRouter(prefix="/business", tags=["business"])


@router.get("/alert-email", response_model=AlertEmailPreference)
def get_alert_email(
    business: Business = Depends(get_current_business), db: Session = Depends(get_db),
) -> AlertEmailPreference:
    subscription = db.get(AlertEmailSubscription, business.id)
    return AlertEmailPreference(enabled=subscription.enabled if subscription else False)


@router.put("/alert-email", response_model=AlertEmailPreference)
def update_alert_email(
    payload: AlertEmailPreference, business: Business = Depends(get_current_business),
    db: Session = Depends(get_db),
) -> AlertEmailPreference:
    values = {"enabled": payload.enabled}
    if not payload.enabled:
        values["sent_at"] = None
    db.execute(
        insert(AlertEmailSubscription).values(business_id=business.id, enabled=payload.enabled)
        .on_conflict_do_update(index_elements=[AlertEmailSubscription.business_id], set_=values)
    )
    db.commit()
    return payload


@router.get("", response_model=BusinessOut)
def get_business(business: Business = Depends(get_current_business)) -> Business:
    """Return the authenticated user's business profile (404 if not yet created)."""
    return business


@router.post("", response_model=BusinessOut, status_code=status.HTTP_201_CREATED)
def create_business(
    payload: BusinessCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Business:
    """Create the authenticated user's single business profile."""
    existing = db.query(Business).filter(Business.owner_id == current_user.id).first()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Business profile already exists for this user",
        )

    business = Business(
        owner_id=current_user.id,
        name=payload.name.strip(),
        vertical=payload.vertical,
        currency=payload.currency.strip().upper(),
        min_cash_reserve=payload.min_cash_reserve,
        slow_stock_days_threshold=payload.slow_stock_days_threshold,
    )
    db.add(business)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Business profile already exists for this user",
        ) from exc
    db.refresh(business)
    return business


@router.patch("", response_model=BusinessOut)
def update_business(
    payload: BusinessUpdate,
    business: Business = Depends(get_current_business),
    db: Session = Depends(get_db),
) -> Business:
    """Update business settings such as currency, minimum reserve, or slow-stock threshold."""
    if payload.name is not None:
        business.name = payload.name.strip()
    if payload.vertical is not None:
        business.vertical = payload.vertical
    if payload.currency is not None:
        business.currency = payload.currency.strip().upper()
    if payload.min_cash_reserve is not None:
        business.min_cash_reserve = payload.min_cash_reserve
    if payload.slow_stock_days_threshold is not None:
        business.slow_stock_days_threshold = payload.slow_stock_days_threshold
    db.commit()
    db.refresh(business)
    return business


_STARTER_CUSTOMERS = [
    ("Rahim General Store", "01711-100101"),
    ("Nadia Catering", "01711-100102"),
    ("Karim Traders", "01711-100103"),
    ("GreenMart Corner", "01711-100104"),
    ("Bhuiyan Hotel", "01711-100105"),
    ("Shapla Minimart", "01711-100106"),
]

_STARTER_SUPPLIERS = [
    ("Padma Wholesale", "01811-200201"),
    ("Metro Distribution", "01811-200202"),
    ("Delta Agro Supply", "01811-200203"),
    ("City Beverage Co.", "01811-200204"),
    ("Bengal Grain Mills", "01811-200205"),
    ("Prime Packaging Ltd.", "01811-200206"),
]

_STARTER_GOODS = [
    ("Basmati Rice 5kg", "RICE-5KG", "bag", "600", "450", "20", "100"),
    ("Soybean Oil 2L", "OIL-2L", "bottle", "400", "300", "25", "120"),
    ("Refined Sugar 1kg", "SUGAR-1KG", "pack", "150", "110", "40", "150"),
    ("Lentils (Masoor Dal) 1kg", "DAL-1KG", "pack", "140", "105", "30", "100"),
    ("Wheat Flour (Atta) 2kg", "ATTA-2KG", "pack", "130", "95", "30", "100"),
    ("Premium Tea Leaf 500g", "TEA-500G", "box", "320", "240", "15", "80"),
]

_STARTER_SERVICES = [
    ("Standard Consultation", "SRV-CONSULT", "session", "2500", "500", "0", "0"),
    ("Monthly Retainer", "SRV-RETAIN", "month", "15000", "3000", "0", "0"),
    ("Express Setup", "SRV-SETUP", "job", "5000", "1200", "0", "0"),
    ("Audit & Review", "SRV-AUDIT", "report", "4000", "800", "0", "0"),
    ("Support Package", "SRV-SUPPORT", "pack", "3000", "600", "0", "0"),
    ("Custom Integration", "SRV-CUSTOM", "hour", "1800", "400", "0", "0"),
]


@router.post("/starter-catalog", response_model=StarterCatalogResponse)
def seed_starter_catalog(
    business: Business = Depends(get_current_business),
    db: Session = Depends(get_db),
) -> StarterCatalogResponse:
    """Idempotently populate starter customers, suppliers, and products for a business."""
    existing_customers = {
        row[0].lower()
        for row in db.query(Customer.name).filter(Customer.business_id == business.id).all()
    }
    existing_suppliers = {
        row[0].lower()
        for row in db.query(Supplier.name).filter(Supplier.business_id == business.id).all()
    }
    existing_skus = {
        row[0].upper()
        for row in db.query(Product.sku).filter(Product.business_id == business.id).all()
    }

    customers_added = 0
    for name, phone in _STARTER_CUSTOMERS:
        if name.lower() not in existing_customers:
            db.add(Customer(business_id=business.id, name=name, phone=phone))
            customers_added += 1

    suppliers_added = 0
    for name, phone in _STARTER_SUPPLIERS:
        if name.lower() not in existing_suppliers:
            db.add(Supplier(business_id=business.id, name=name, phone=phone))
            suppliers_added += 1

    is_service = business.vertical == "service"
    catalog = _STARTER_SERVICES if is_service else _STARTER_GOODS
    today = dt.date.today()
    products_added = 0

    for name, sku, unit, sale_price, avg_cost, reorder_lvl, opening_qty in catalog:
        if sku.upper() in existing_skus:
            continue
        product = Product(
            business_id=business.id,
            name=name,
            sku=sku,
            kind="service" if is_service else "goods",
            unit=unit,
            track_inventory=not is_service,
            reorder_level=Decimal(reorder_lvl),
            sale_price=Decimal(sale_price),
            avg_cost=Decimal(avg_cost),
        )
        db.add(product)
        db.flush()
        if not is_service and Decimal(opening_qty) > Decimal("0"):
            ledger.set_opening_stock(
                db,
                business.id,
                OpeningStockCreate(
                    product_id=product.id,
                    qty=Decimal(opening_qty),
                    unit_cost=Decimal(avg_cost),
                    date=today,
                ),
            )
        products_added += 1

    db.commit()
    return StarterCatalogResponse(
        customers_added=customers_added,
        suppliers_added=suppliers_added,
        products_added=products_added,
    )
