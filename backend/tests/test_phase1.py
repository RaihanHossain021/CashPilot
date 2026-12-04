import datetime as dt
import uuid
from decimal import Decimal

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Business, CashMovement, User
from app.services import google_identity
from tests.auth_helpers import (
    AUTH_EMAIL_OUTBOX,
    register_verified_user,
    verify_registered_email,
)


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_register_login_and_token_claims(client: TestClient, db_session: Session) -> None:
    res = client.post(
        "/api/v1/auth/register",
        json={
            "email": "Alice@Example.COM",
            "password": "strong-password-123",
            "name": "Alice Merchant",
        },
    )
    assert res.status_code == 202
    assert db_session.query(User).filter(User.email == "alice@example.com").first() is None
    body = verify_registered_email(client, "alice@example.com")
    assert body["token_type"] == "bearer"
    assert body["user"]["email"] == "alice@example.com"

    decoded = jwt.decode(
        body["access_token"],
        settings.jwt_secret,
        algorithms=[settings.jwt_algorithm],
    )
    assert decoded["sub"] == body["user"]["id"]
    assert "business_id" not in decoded

    dup = client.post(
        "/api/v1/auth/register",
        json={
            "email": "alice@example.com",
            "password": "strong-password-123",
            "name": "Alice Again",
        },
    )
    assert dup.status_code == 409

    login_ok = client.post(
        "/api/v1/auth/login",
        json={"email": "  ALICE@example.com ", "password": "strong-password-123"},
    )
    assert login_ok.status_code == 200
    assert login_ok.json()["user"]["email"] == "alice@example.com"

    login_bad_pw = client.post(
        "/api/v1/auth/login",
        json={"email": "alice@example.com", "password": "wrong-password"},
    )
    assert login_bad_pw.status_code == 401

    login_missing = client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@example.com", "password": "strong-password-123"},
    )
    assert login_missing.status_code == 401


def test_email_verification_rejects_wrong_codes_and_throttles_attempts(
    client: TestClient,
    db_session: Session,
) -> None:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "verify@example.com", "password": "password1234", "name": "Verify"},
    )
    assert response.status_code == 202
    code = AUTH_EMAIL_OUTBOX[("registration", "verify@example.com")]
    wrong_code = "000000" if code != "000000" else "000001"

    for attempt in range(settings.email_code_max_attempts):
        response = client.post(
            "/api/v1/auth/verify-email",
            json={"email": "verify@example.com", "code": wrong_code},
        )
        assert response.status_code == (400 if attempt < settings.email_code_max_attempts - 1 else 429)
    assert db_session.query(User).filter(User.email == "verify@example.com").first() is None


def test_password_reset_code_changes_password_and_does_not_disclose_account_existence(
    client: TestClient,
) -> None:
    register_verified_user(client, "reset@example.com", "old-password-123", "Reset Owner")
    known = client.post(
        "/api/v1/auth/password-reset/request",
        json={"email": "reset@example.com"},
    )
    unknown = client.post(
        "/api/v1/auth/password-reset/request",
        json={"email": "unknown@example.com"},
    )
    assert known.status_code == 200
    assert unknown.status_code == 200
    assert known.json() == unknown.json()

    code = AUTH_EMAIL_OUTBOX[("password_reset", "reset@example.com")]
    changed = client.post(
        "/api/v1/auth/password-reset/confirm",
        json={
            "email": "reset@example.com",
            "code": code,
            "new_password": "new-password-123",
        },
    )
    assert changed.status_code == 200
    assert client.post(
        "/api/v1/auth/login",
        json={"email": "reset@example.com", "password": "old-password-123"},
    ).status_code == 401
    assert client.post(
        "/api/v1/auth/login",
        json={"email": "reset@example.com", "password": "new-password-123"},
    ).status_code == 200


def test_google_sign_in_requires_verified_email_and_returns_token(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        google_identity,
        "verify_google_credential",
        lambda _credential: {
            "email": "google@example.com",
            "email_verified": True,
            "name": "Google Owner",
        },
    )
    response = client.post("/api/v1/auth/google", json={"credential": "test-token"})

    assert response.status_code == 200
    assert response.json()["user"]["email"] == "google@example.com"
    assert response.json()["user"]["name"] == "Google Owner"
    assert db_session.query(User).filter(User.email == "google@example.com").count() == 1

    monkeypatch.setattr(
        google_identity,
        "verify_google_credential",
        lambda _credential: {
            "email": "unverified@example.com",
            "email_verified": False,
            "name": "Unverified",
        },
    )
    rejected = client.post("/api/v1/auth/google", json={"credential": "test-token"})
    assert rejected.status_code == 401
    assert db_session.query(User).filter(User.email == "unverified@example.com").count() == 0


def test_business_onboarding_and_one_per_user(client: TestClient) -> None:
    reg = register_verified_user(
        client, "owner@example.com", "strong-password-123", "Shop Owner"
    )
    token = reg["access_token"]

    missing_biz = client.get("/api/v1/business", headers=_auth_headers(token))
    assert missing_biz.status_code == 404

    created = client.post(
        "/api/v1/business",
        headers=_auth_headers(token),
        json={
            "name": "Corner Mart",
            "vertical": "grocery",
            "currency": "BDT",
            "min_cash_reserve": "5000.00",
            "slow_stock_days_threshold": 45,
        },
    )
    assert created.status_code == 201
    biz = created.json()
    assert biz["name"] == "Corner Mart"
    assert biz["min_cash_reserve"] == "5000.0000"

    fetched = client.get("/api/v1/business", headers=_auth_headers(token))
    assert fetched.status_code == 200
    assert fetched.json()["id"] == biz["id"]

    second_biz = client.post(
        "/api/v1/business",
        headers=_auth_headers(token),
        json={"name": "Second Shop", "vertical": "service", "currency": "USD"},
    )
    assert second_biz.status_code == 409


def test_tenant_isolation_and_master_data(client: TestClient) -> None:
    token_a = register_verified_user(
        client, "a@example.com", "password1234", "Owner A"
    )["access_token"]
    token_b = register_verified_user(
        client, "b@example.com", "password1234", "Owner B"
    )["access_token"]

    biz_a = client.post(
        "/api/v1/business",
        headers=_auth_headers(token_a),
        json={"name": "Alpha Grocer", "vertical": "grocery", "currency": "USD"},
    ).json()
    biz_b = client.post(
        "/api/v1/business",
        headers=_auth_headers(token_b),
        json={"name": "Beta Services", "vertical": "service", "currency": "USD"},
    ).json()

    # Passing a spoofed business_id in body must not leak or override tenant A.
    cust_a = client.post(
        "/api/v1/customers",
        headers=_auth_headers(token_a),
        json={"name": "Customer A", "phone": "111", "business_id": biz_b["id"]},
    )
    assert cust_a.status_code == 201
    assert cust_a.json()["business_id"] == biz_a["id"]

    sup_b = client.post(
        "/api/v1/suppliers",
        headers=_auth_headers(token_b),
        json={"name": "Supplier B", "phone": "222"},
    )
    assert sup_b.status_code == 201
    assert sup_b.json()["business_id"] == biz_b["id"]

    prod_a = client.post(
        "/api/v1/products",
        headers=_auth_headers(token_a),
        json={
            "name": "Rice 5kg",
            "sku": "RICE-5",
            "kind": "goods",
            "unit": "bag",
            "sale_price": "12.50",
            "avg_cost": "9.00",
        },
    )
    assert prod_a.status_code == 201
    assert prod_a.json()["sale_price"] == "12.5000"

    # Same SKU is rejected inside business A, but allowed inside business B.
    dup_sku_a = client.post(
        "/api/v1/products",
        headers=_auth_headers(token_a),
        json={"name": "Rice Duplicate", "sku": "RICE-5"},
    )
    assert dup_sku_a.status_code == 409

    prod_b = client.post(
        "/api/v1/products",
        headers=_auth_headers(token_b),
        json={"name": "Consulting Hour", "sku": "RICE-5", "kind": "service", "track_inventory": False},
    )
    assert prod_b.status_code == 201

    assert [c["name"] for c in client.get("/api/v1/customers", headers=_auth_headers(token_a)).json()] == [
        "Customer A"
    ]
    assert client.get("/api/v1/customers", headers=_auth_headers(token_b)).json() == []
    assert client.get("/api/v1/suppliers", headers=_auth_headers(token_a)).json() == []
    assert [s["name"] for s in client.get("/api/v1/suppliers", headers=_auth_headers(token_b)).json()] == [
        "Supplier B"
    ]
    assert [p["name"] for p in client.get("/api/v1/products", headers=_auth_headers(token_a)).json()] == [
        "Rice 5kg"
    ]
    assert [p["name"] for p in client.get("/api/v1/products", headers=_auth_headers(token_b)).json()] == [
        "Consulting Hour"
    ]


def test_cash_movement_partial_idempotency_index(db_session: Session) -> None:
    user = User(id=uuid.uuid4(), email="idem@example.com", password_hash="x", name="Idem")
    db_session.add(user)
    db_session.flush()
    biz = Business(id=uuid.uuid4(), owner_id=user.id, name="Idem Shop")
    db_session.add(biz)
    db_session.flush()

    today = dt.date.today()
    # Multiple NULL idempotency_key rows are allowed for the same business.
    db_session.add_all(
        [
            CashMovement(business_id=biz.id, date=today, signed_amount=Decimal("100.00")),
            CashMovement(business_id=biz.id, date=today, signed_amount=Decimal("200.00")),
        ]
    )
    db_session.commit()

    # Duplicate non-null (business_id, idempotency_key) must fail at DB level.
    db_session.add(
        CashMovement(
            business_id=biz.id,
            date=today,
            signed_amount=Decimal("50.00"),
            idempotency_key="pay-1",
        )
    )
    db_session.commit()

    db_session.add(
        CashMovement(
            business_id=biz.id,
            date=today,
            signed_amount=Decimal("50.00"),
            idempotency_key="pay-1",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_starter_catalog_populates_and_is_idempotent(client: TestClient) -> None:
    token = register_verified_user(
        client, "starter@example.com", "password1234", "Starter Owner"
    )["access_token"]
    client.post(
        "/api/v1/business",
        headers=_auth_headers(token),
        json={"name": "Starter Mart", "vertical": "grocery", "currency": "BDT"},
    )

    first = client.post("/api/v1/business/starter-catalog", headers=_auth_headers(token))
    assert first.status_code == 200
    assert first.json() == {"customers_added": 6, "suppliers_added": 6, "products_added": 6}

    second = client.post("/api/v1/business/starter-catalog", headers=_auth_headers(token))
    assert second.status_code == 200
    assert second.json() == {"customers_added": 0, "suppliers_added": 0, "products_added": 0}

    customers = client.get("/api/v1/customers", headers=_auth_headers(token)).json()
    suppliers = client.get("/api/v1/suppliers", headers=_auth_headers(token)).json()
    products = client.get("/api/v1/products", headers=_auth_headers(token)).json()
    assert len(customers) == 6
    assert len(suppliers) == 6
    assert len(products) == 6
