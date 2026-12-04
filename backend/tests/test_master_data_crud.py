from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Transaction, TransactionItem


def _business(client: TestClient) -> dict[str, str]:
    token = client.post(
        "/api/v1/auth/register",
        json={"email": "crud@example.com", "password": "password1234", "name": "CRUD Owner"},
    ).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    client.post(
        "/api/v1/business",
        headers=headers,
        json={"name": "CRUD Shop", "vertical": "grocery", "currency": "BDT"},
    )
    return headers


def test_master_data_update_delete_and_name_validation(client: TestClient) -> None:
    headers = _business(client)

    numeric_name = client.post("/api/v1/customers", headers=headers, json={"name": "12345"})
    assert numeric_name.status_code == 422
    customer = client.post(
        "/api/v1/customers", headers=headers, json={"name": "  Shop 24  ", "phone": "+880 1712-345678"}
    )
    assert customer.status_code == 201
    assert customer.json()["name"] == "Shop 24"
    assert customer.json()["phone"] == "+880 1712-345678"
    updated_customer = client.put(
        f"/api/v1/customers/{customer.json()['id']}",
        headers=headers,
        json={"name": "Shop 25", "phone": "+880 1812-345678"},
    )
    assert updated_customer.status_code == 200
    assert updated_customer.json()["name"] == "Shop 25"
    assert updated_customer.json()["phone"] == "+880 1812-345678"
    assert client.delete(f"/api/v1/customers/{customer.json()['id']}", headers=headers).json() == {"deleted": True}

    supplier = client.post("/api/v1/suppliers", headers=headers, json={"name": "Supplier 1"}).json()
    supplier_update = client.put(
        f"/api/v1/suppliers/{supplier['id']}", headers=headers, json={"name": "Supplier 2", "phone": None}
    )
    assert supplier_update.status_code == 200
    assert supplier_update.json()["name"] == "Supplier 2"
    assert client.delete(f"/api/v1/suppliers/{supplier['id']}", headers=headers).json() == {"deleted": True}

    numeric_product = client.post(
        "/api/v1/products", headers=headers, json={"name": "0000", "sku": "SKU-1"}
    )
    assert numeric_product.status_code == 422
    product = client.post(
        "/api/v1/products",
        headers=headers,
        json={"name": "Item 1", "sku": "ITEM-1", "sale_price": "1250.50", "avg_cost": "700.25"},
    ).json()
    product_update = client.put(
        f"/api/v1/products/{product['id']}",
        headers=headers,
        json={
            "name": "Updated Item 1", "sku": "ITEM-1A", "kind": "goods", "unit": "pcs",
            "track_inventory": True, "reorder_level": "5", "sale_price": "1500.50",
            "avg_cost": "710.25", "expiry_date": None,
        },
    )
    assert product_update.status_code == 200
    assert product_update.json()["name"] == "Updated Item 1"
    assert product_update.json()["sale_price"] == "1500.5000"
    assert client.delete(f"/api/v1/products/{product['id']}", headers=headers).json() == {"deleted": True}


def test_linked_master_data_cannot_be_deleted(client: TestClient, db_session: Session) -> None:
    headers = _business(client)
    customer = client.post("/api/v1/customers", headers=headers, json={"name": "Buyer"}).json()
    supplier = client.post("/api/v1/suppliers", headers=headers, json={"name": "Vendor"}).json()
    product = client.post(
        "/api/v1/products", headers=headers, json={"name": "Item", "sku": "ITEM-1", "sale_price": "10"}
    ).json()

    purchase = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "type": "purchase", "supplier_id": supplier["id"], "date": "2026-11-01", "paid_amount": "0",
            "items": [{"product_id": product["id"], "qty": "2", "unit_price": "5"}],
        },
    )
    assert purchase.status_code == 201
    sale = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "type": "sale", "customer_id": customer["id"], "date": "2026-11-02", "paid_amount": "10",
            "items": [{"product_id": product["id"], "qty": "1", "unit_price": "10"}],
        },
    )
    assert sale.status_code == 201

    assert client.delete(f"/api/v1/customers/{customer['id']}", headers=headers).status_code == 409
    assert client.delete(f"/api/v1/suppliers/{supplier['id']}", headers=headers).status_code == 409
    assert client.delete(f"/api/v1/products/{product['id']}", headers=headers).status_code == 409
    assert db_session.query(Transaction).count() == 2
    assert db_session.query(TransactionItem).count() == 2
