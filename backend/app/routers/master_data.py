import datetime as dt
import unicodedata
import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import get_current_business_id
from app.db import get_db
from app.models import Customer, InventoryMovement, Product, Supplier, Transaction, TransactionItem
from app.services import ledger
from app.schemas import (
    CustomerCreate,
    CustomerOut,
    CustomerUpdate,
    ProductCreate,
    ProductOut,
    ProductUpdate,
    ProductWithInitialStockCreate,
    OpeningStockCreate,
    SupplierCreate,
    SupplierOut,
    SupplierUpdate,
    TransactionCreate,
    TransactionItemCreate,
)

router = APIRouter(tags=["master-data"])


def _ensure_product_name_available(db: Session, business_id: uuid.UUID, name: str) -> None:
    target = unicodedata.normalize("NFC", name).strip().casefold()
    existing_names = db.query(Product.name).filter(Product.business_id == business_id).all()
    if any(unicodedata.normalize("NFC", product_name).strip().casefold() == target for (product_name,) in existing_names):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A product named '{name}' already exists. Add stock to that product instead.",
        )


@router.get("/customers", response_model=list[CustomerOut])
def list_customers(
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> list[Customer]:
    return (
        db.query(Customer)
        .filter(Customer.business_id == business_id)
        .order_by(Customer.name.asc())
        .all()
    )


@router.post("/customers", response_model=CustomerOut, status_code=status.HTTP_201_CREATED)
def create_customer(
    payload: CustomerCreate,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> Customer:
    customer = Customer(
        business_id=business_id,
        name=payload.name.strip(),
        phone=payload.phone.strip() if payload.phone else None,
    )
    db.add(customer)
    db.commit()
    db.refresh(customer)
    return customer


@router.put("/customers/{customer_id}", response_model=CustomerOut)
def update_customer(
    customer_id: uuid.UUID,
    payload: CustomerUpdate,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> Customer:
    customer = (
        db.query(Customer)
        .filter(Customer.id == customer_id, Customer.business_id == business_id)
        .with_for_update()
        .first()
    )
    if customer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found")
    customer.name = payload.name
    customer.phone = payload.phone
    db.commit()
    db.refresh(customer)
    return customer


@router.delete("/customers/{customer_id}")
def delete_customer(
    customer_id: uuid.UUID,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    customer = (
        db.query(Customer)
        .filter(Customer.id == customer_id, Customer.business_id == business_id)
        .with_for_update()
        .first()
    )
    if customer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found")
    has_transactions = (
        db.query(Transaction.id)
        .filter(Transaction.business_id == business_id, Transaction.customer_id == customer.id)
        .first()
        is not None
    )
    if has_transactions:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This customer has linked transaction history and cannot be deleted. The financial history has been preserved.",
        )
    db.delete(customer)
    db.commit()
    return {"deleted": True}


@router.get("/suppliers", response_model=list[SupplierOut])
def list_suppliers(
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> list[Supplier]:
    return (
        db.query(Supplier)
        .filter(Supplier.business_id == business_id)
        .order_by(Supplier.name.asc())
        .all()
    )


@router.post("/suppliers", response_model=SupplierOut, status_code=status.HTTP_201_CREATED)
def create_supplier(
    payload: SupplierCreate,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> Supplier:
    supplier = Supplier(
        business_id=business_id,
        name=payload.name.strip(),
        phone=payload.phone.strip() if payload.phone else None,
    )
    db.add(supplier)
    db.commit()
    db.refresh(supplier)
    return supplier


@router.put("/suppliers/{supplier_id}", response_model=SupplierOut)
def update_supplier(
    supplier_id: uuid.UUID,
    payload: SupplierUpdate,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> Supplier:
    supplier = (
        db.query(Supplier)
        .filter(Supplier.id == supplier_id, Supplier.business_id == business_id)
        .with_for_update()
        .first()
    )
    if supplier is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Supplier not found")
    supplier.name = payload.name
    supplier.phone = payload.phone
    db.commit()
    db.refresh(supplier)
    return supplier


@router.delete("/suppliers/{supplier_id}")
def delete_supplier(
    supplier_id: uuid.UUID,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    supplier = (
        db.query(Supplier)
        .filter(Supplier.id == supplier_id, Supplier.business_id == business_id)
        .with_for_update()
        .first()
    )
    if supplier is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Supplier not found")
    has_transactions = (
        db.query(Transaction.id)
        .filter(Transaction.business_id == business_id, Transaction.supplier_id == supplier.id)
        .first()
        is not None
    )
    if has_transactions:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This supplier has linked purchase history and cannot be deleted. The financial history has been preserved.",
        )
    db.delete(supplier)
    db.commit()
    return {"deleted": True}


@router.get("/products", response_model=list[ProductOut])
def list_products(
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> list[Product]:
    return (
        db.query(Product)
        .filter(Product.business_id == business_id)
        .order_by(Product.name.asc())
        .all()
    )


@router.post("/products", response_model=ProductOut, status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreate,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> Product:
    _ensure_product_name_available(db, business_id, payload.name)
    sku = payload.sku.strip()
    product = Product(
        business_id=business_id,
        name=payload.name.strip(),
        sku=sku,
        kind=payload.kind,
        unit=payload.unit.strip(),
        track_inventory=payload.track_inventory,
        reorder_level=payload.reorder_level,
        sale_price=payload.sale_price,
        avg_cost=payload.avg_cost,
        expiry_date=payload.expiry_date,
    )
    db.add(product)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A product with SKU '{sku}' already exists in this business",
        ) from exc
    db.refresh(product)
    return product


@router.post(
    "/products/with-initial-stock",
    response_model=ProductOut,
    status_code=status.HTTP_201_CREATED,
)
def create_product_with_initial_stock(
    payload: ProductWithInitialStockCreate,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> Product:
    if not payload.product.track_inventory:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Initial stock can only be recorded for inventory-tracked products",
        )
    _ensure_product_name_available(db, business_id, payload.product.name)
    if payload.supplier_id is not None and not db.query(Supplier.id).filter(
        Supplier.id == payload.supplier_id,
        Supplier.business_id == business_id,
    ).first():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found for this business",
        )

    product = Product(
        business_id=business_id,
        name=payload.product.name.strip(),
        sku=payload.product.sku.strip(),
        kind=payload.product.kind,
        unit=payload.product.unit.strip(),
        track_inventory=payload.product.track_inventory,
        reorder_level=payload.product.reorder_level,
        sale_price=payload.product.sale_price,
        avg_cost=payload.product.avg_cost,
        expiry_date=payload.product.expiry_date,
    )
    db.add(product)
    try:
        db.flush()
        if payload.record_as_purchase:
            if payload.paid_amount is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="paid_amount is required when the initial stock is recorded as a purchase",
                )
            ledger.create_transaction(
                db=db,
                business_id=business_id,
                payload=TransactionCreate(
                    type="purchase",
                    supplier_id=payload.supplier_id,
                    date=payload.date or dt.date.today(),
                    due_date=payload.due_date,
                    notes=payload.notes,
                    paid_amount=payload.paid_amount,
                    discount=payload.discount,
                    idempotency_key=payload.idempotency_key,
                    items=[
                        TransactionItemCreate(
                            product_id=product.id,
                            qty=payload.qty,
                            unit_price=payload.unit_cost,
                        ),
                    ],
                ),
            )
        else:
            ledger.set_opening_stock(
                db=db,
                business_id=business_id,
                payload=OpeningStockCreate(
                    product_id=product.id,
                    qty=payload.qty,
                    unit_cost=payload.unit_cost,
                    date=payload.date,
                ),
            )
        db.commit()
        db.refresh(product)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A product with SKU '{payload.product.sku}' already exists in this business",
        ) from exc
    except Exception:
        db.rollback()
        raise
    return product


@router.put("/products/{product_id}", response_model=ProductOut)
def update_product(
    product_id: uuid.UUID,
    payload: ProductUpdate,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> Product:
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.business_id == business_id)
        .with_for_update()
        .first()
    )
    if product is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found")
    product.name = payload.name
    product.sku = payload.sku
    product.kind = payload.kind
    product.unit = payload.unit
    product.track_inventory = payload.track_inventory
    product.reorder_level = payload.reorder_level
    product.sale_price = payload.sale_price
    product.avg_cost = payload.avg_cost
    product.expiry_date = payload.expiry_date
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A product with SKU '{payload.sku}' already exists in this business",
        ) from exc
    db.refresh(product)
    return product


@router.delete("/products/{product_id}")
def delete_product(
    product_id: uuid.UUID,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.business_id == business_id)
        .with_for_update()
        .first()
    )
    if product is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found")
    has_transaction_items = (
        db.query(TransactionItem.id)
        .filter(TransactionItem.product_id == product.id)
        .first()
        is not None
    )
    has_inventory_movements = (
        db.query(InventoryMovement.id)
        .filter(
            InventoryMovement.business_id == business_id,
            InventoryMovement.product_id == product.id,
        )
        .first()
        is not None
    )
    if has_transaction_items or has_inventory_movements:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This product has linked sales, purchases, or stock movement history and cannot be deleted. The history has been preserved.",
        )
    db.delete(product)
    db.commit()
    return {"deleted": True}
