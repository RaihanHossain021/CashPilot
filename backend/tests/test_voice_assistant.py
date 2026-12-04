import uuid
from decimal import Decimal
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.advisor.agent import rate_limiter
from app.advisor.llm import StructuredAnswerResult
from app.config import settings
from app.models import CashMovement, InventoryMovement, Product, Transaction, User
from app.services import voice as voice_service


class MockVoiceLLM:
    model_name = "mock-voice-parser"

    def __init__(self, payload: dict[str, Any]) -> None:
        self.payload = payload
        self.contents: list[Any] = []

    def generate_structured_json(
        self,
        contents: list[Any],
        system_instruction: str,
        response_schema: dict[str, Any],
        timeout_seconds: float,
    ) -> StructuredAnswerResult:
        assert "never execute a command" in system_instruction.lower()
        assert "properties" in response_schema
        assert timeout_seconds > 0
        self.contents = contents
        return StructuredAnswerResult(payload=self.payload, token_usage={})


def _setup_business(client: TestClient, email: str, name: str) -> dict[str, str]:
    token = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "password1234", "name": name},
    ).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    client.post(
        "/api/v1/business",
        headers=headers,
        json={"name": f"{name} Biz", "vertical": "grocery", "currency": "BDT"},
    )
    return headers


def _mock_parser(
    monkeypatch: Any,
    payload: dict[str, Any],
    constructed_kwargs: dict[str, Any] | None = None,
) -> MockVoiceLLM:
    parser = MockVoiceLLM(payload)

    def create_parser(**kwargs: Any) -> MockVoiceLLM:
        if constructed_kwargs is not None:
            constructed_kwargs.update(kwargs)
        return parser

    monkeypatch.setattr(voice_service, "has_configured_voice_gemini_key", lambda: True)
    monkeypatch.setattr(voice_service, "GeminiAdvisorLLM", create_parser)
    voice_service.voice_rate_limiter.reset()
    return parser


def test_voice_parser_returns_draft_without_writing_records(
    client: TestClient,
    db_session: Session,
    monkeypatch: Any,
) -> None:
    headers = _setup_business(client, "voice-parser@example.com", "Voice Parser")
    constructor_args: dict[str, Any] = {}
    parser = _mock_parser(
        monkeypatch,
        {
            "action": "create",
            "entity": "product",
            "name": "Rice",
            "unit": "kg",
            "sale_price": "55",
            "avg_cost": "40",
            "transaction_type": "unknown",
            "items": [],
        },
        constructed_kwargs=constructor_args,
    )
    monkeypatch.setattr(settings, "gemini_voice_api_key", "test-voice-api-key")

    user = db_session.query(User).filter(User.email == "voice-parser@example.com").one()
    rate_limiter.reset()
    for _ in range(settings.advisor_rate_limit_per_min):
        rate_limiter.check(user.id, settings.advisor_rate_limit_per_min)

    response = client.post(
        "/api/v1/voice/parse-command",
        headers=headers,
        json={"message": "Add rice at 55 taka", "language": "en", "today": "2026-12-01"},
    )

    assert response.status_code == 200
    assert response.json()["draft"]["name"] == "Rice"
    assert response.json()["missing_fields"] == []
    assert '"latest_user_message": "Add rice at 55 taka"' in parser.contents[0]
    assert constructor_args == {"api_key": "test-voice-api-key"}
    assert db_session.query(Product).count() == 0
    assert db_session.query(Transaction).count() == 0


def test_voice_parser_requires_its_own_gemini_key(
    client: TestClient,
    monkeypatch: Any,
) -> None:
    headers = _setup_business(client, "voice-key-required@example.com", "Voice Key Required")
    monkeypatch.setattr(settings, "gemini_api_key", "advisor-test-key")
    monkeypatch.setattr(settings, "gemini_voice_api_key", "")

    response = client.post(
        "/api/v1/voice/parse-command",
        headers=headers,
        json={"message": "Add rice", "language": "en", "today": "2026-12-01"},
    )

    assert response.status_code == 503
    assert "GEMINI_VOICE_API_KEY" in response.json()["detail"]


def test_voice_parser_reports_missing_product_fields(
    client: TestClient,
    monkeypatch: Any,
) -> None:
    headers = _setup_business(client, "voice-missing@example.com", "Voice Missing")
    _mock_parser(
        monkeypatch,
        {
            "action": "create",
            "entity": "product",
            "name": None,
            "sale_price": None,
            "transaction_type": "unknown",
            "items": [],
        },
    )

    response = client.post(
        "/api/v1/voice/parse-command",
        headers=headers,
        json={"message": "Add a product", "language": "en", "today": "2026-12-01"},
    )

    assert response.status_code == 200
    assert response.json()["missing_fields"] == ["name", "unit", "sale_price", "avg_cost"]


def test_new_product_and_initial_stock_are_created_together_and_duplicates_are_rejected(
    client: TestClient,
    db_session: Session,
) -> None:
    headers = _setup_business(client, "voice-product-stock@example.com", "Voice Product Stock")
    payload = {
        "product": {
            "name": "Basmati Rice",
            "sku": "VOICE-BASMATI",
            "kind": "goods",
            "unit": "kg",
            "track_inventory": True,
            "reorder_level": "5",
            "sale_price": "120",
            "avg_cost": "70",
        },
        "qty": "10",
        "unit_cost": "70",
        "date": "2026-12-01",
        "record_as_purchase": False,
    }

    response = client.post("/api/v1/products/with-initial-stock", headers=headers, json=payload)

    assert response.status_code == 201
    product_id = uuid.UUID(response.json()["id"])
    assert db_session.query(Product).filter(Product.id == product_id).count() == 1
    assert db_session.query(func.sum(InventoryMovement.qty_delta)).filter(
        InventoryMovement.product_id == product_id,
    ).scalar() == Decimal("10.0000")
    assert db_session.query(Transaction).count() == 0

    duplicate_payload = {
        **payload,
        "product": {**payload["product"], "sku": "VOICE-BASMATI-DUP"},
    }
    duplicate = client.post(
        "/api/v1/products/with-initial-stock",
        headers=headers,
        json=duplicate_payload,
    )
    assert duplicate.status_code == 409
    assert db_session.query(Product).filter(Product.business_id == uuid.UUID(response.json()["business_id"])).count() == 1
    assert db_session.query(func.sum(InventoryMovement.qty_delta)).filter(
        InventoryMovement.product_id == product_id,
    ).scalar() == Decimal("10.0000")


def test_new_product_initial_stock_can_be_recorded_as_supplier_purchase(
    client: TestClient,
    db_session: Session,
) -> None:
    headers = _setup_business(client, "voice-product-purchase@example.com", "Voice Product Purchase")
    supplier = client.post(
        "/api/v1/suppliers",
        headers=headers,
        json={"name": "Rice Wholesale"},
    )
    assert supplier.status_code == 201
    response = client.post(
        "/api/v1/products/with-initial-stock",
        headers=headers,
        json={
            "product": {
                "name": "Premium Rice",
                "sku": "VOICE-PREMIUM-RICE",
                "kind": "goods",
                "unit": "kg",
                "track_inventory": True,
                "reorder_level": "5",
                "sale_price": "120",
                "avg_cost": "70",
            },
            "qty": "10",
            "unit_cost": "70",
            "date": "2026-12-01",
            "record_as_purchase": True,
            "supplier_id": supplier.json()["id"],
            "paid_amount": "300",
            "discount": "50",
            "idempotency_key": "voice-product-purchase-once",
        },
    )

    assert response.status_code == 201
    transaction = db_session.query(Transaction).one()
    assert transaction.type == "purchase"
    assert transaction.supplier_id == uuid.UUID(supplier.json()["id"])
    assert transaction.total == Decimal("650.0000")
    assert transaction.discount == Decimal("50.0000")
    assert transaction.status == "posted"
    paid_cash = db_session.query(func.sum(CashMovement.signed_amount)).filter(
        CashMovement.transaction_id == transaction.id,
        CashMovement.kind == "payment",
    ).scalar()
    assert paid_cash == Decimal("-300.0000")


def test_void_purchase_reverses_cash_and_recalculates_average_cost(
    client: TestClient,
    db_session: Session,
) -> None:
    headers = _setup_business(client, "voice-void-purchase@example.com", "Void Purchase")
    product = client.post(
        "/api/v1/products",
        headers=headers,
        json={"name": "Tea", "sku": "TEA-VOID", "sale_price": "40"},
    ).json()
    client.post(
        "/api/v1/inventory/opening",
        headers=headers,
        json={"product_id": product["id"], "qty": "5", "unit_cost": "10", "date": "2026-11-01"},
    )
    purchase = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "type": "purchase",
            "date": "2026-11-02",
            "paid_amount": "100",
            "items": [{"product_id": product["id"], "qty": "5", "unit_price": "20"}],
        },
    ).json()
    db_product = db_session.get(Product, product["id"])
    assert db_product is not None
    assert db_product.avg_cost == Decimal("15.0000")

    response = client.post(
        f"/api/v1/transactions/{purchase['id']}/void",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["status"] == "void"
    db_session.refresh(db_product)
    assert db_product.avg_cost == Decimal("10.0000")
    stock = db_session.query(func.sum(InventoryMovement.qty_delta)).filter(
        InventoryMovement.product_id == product["id"],
    ).scalar()
    assert stock == Decimal("5.0000")
    cash_for_transaction = db_session.query(func.sum(CashMovement.signed_amount)).filter(
        CashMovement.transaction_id == uuid.UUID(purchase["id"]),
    ).scalar()
    assert cash_for_transaction == Decimal("0.0000")
    cash_dates = {
        movement.date.isoformat()
        for movement in db_session.query(CashMovement)
        .filter(CashMovement.transaction_id == uuid.UUID(purchase["id"]))
        .all()
    }
    assert cash_dates == {"2026-11-02"}


def test_void_rejects_purchase_that_would_make_stock_history_negative(
    client: TestClient,
    db_session: Session,
) -> None:
    headers = _setup_business(client, "voice-void-stock@example.com", "Void Stock")
    product = client.post(
        "/api/v1/products",
        headers=headers,
        json={"name": "Oil", "sku": "OIL-VOID", "sale_price": "30"},
    ).json()
    purchase = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "type": "purchase",
            "date": "2026-11-01",
            "paid_amount": "100",
            "items": [{"product_id": product["id"], "qty": "5", "unit_price": "20"}],
        },
    ).json()
    sale = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "type": "sale",
            "date": "2026-11-02",
            "paid_amount": "120",
            "items": [{"product_id": product["id"], "qty": "4"}],
        },
    )
    assert sale.status_code == 201

    response = client.post(
        f"/api/v1/transactions/{purchase['id']}/void",
        headers=headers,
    )

    assert response.status_code == 409
    assert "stock negative" in response.json()["detail"]
    stored_purchase = db_session.get(Transaction, uuid.UUID(purchase["id"]))
    assert stored_purchase is not None
    assert stored_purchase.status == "posted"


def test_void_rejects_original_transaction_with_posted_return(
    client: TestClient,
) -> None:
    headers = _setup_business(client, "voice-void-return@example.com", "Void Return")
    customer = client.post(
        "/api/v1/customers",
        headers=headers,
        json={"name": "Customer"},
    ).json()
    product = client.post(
        "/api/v1/products",
        headers=headers,
        json={"name": "Bread", "sku": "BREAD-VOID", "sale_price": "20"},
    ).json()
    client.post(
        "/api/v1/inventory/opening",
        headers=headers,
        json={"product_id": product["id"], "qty": "5", "unit_cost": "10", "date": "2026-11-01"},
    )
    sale = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "type": "sale",
            "customer_id": customer["id"],
            "date": "2026-11-02",
            "paid_amount": "40",
            "items": [{"product_id": product["id"], "qty": "2"}],
        },
    ).json()
    returned = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "type": "sale_return",
            "original_transaction_id": sale["id"],
            "date": "2026-11-03",
            "items": [{"product_id": product["id"], "qty": "1"}],
        },
    )
    assert returned.status_code == 201

    response = client.post(
        f"/api/v1/transactions/{sale['id']}/void",
        headers=headers,
    )

    assert response.status_code == 409
    assert "return transactions first" in response.json()["detail"]
