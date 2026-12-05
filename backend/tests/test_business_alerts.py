import datetime as dt
import smtplib
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from app import alert_worker
from app.schemas import BusinessAlert, ForecastDayOut, ReadinessResponse
from app.services.alerts import evaluate
from tests.test_phase6_readiness_dashboard import AS_OF, _dummy_forecast, _dummy_inventory


@pytest.mark.parametrize(("first_day", "balance", "status"), [
    (7, "9", "critical"), (8, "9", "watch"),
    (14, "-1", "critical"), (15, "-1", "watch"),
    (30, "9", "watch"), (30, "10", "healthy"),
])
def test_alert_uses_first_breach_and_inclusive_windows(first_day, balance, status):
    reserve = Decimal("10")
    daily = [
        ForecastDayOut(
            date=AS_OF + dt.timedelta(days=day), opening_cash=Decimal("20"),
            confirmed_inflows=0, expected_inflows=0, estimated_inflows=0,
            confirmed_outflows=0, expected_outflows=0, estimated_outflows=0,
            closing_cash=Decimal(balance if day == first_day else "-2" if day == 30 and first_day < 30 else "20"),
            below_reserve=day == first_day or (day == 30 and first_day < 30),
        )
        for day in range(1, 31)
    ]
    projection = _dummy_forecast(Decimal("-2"), reserve).model_copy(update={"horizon_days": 30, "daily": daily})
    profile = ReadinessResponse(currency="BDT", overall_status="green", dimensions=[])
    inventory = _dummy_inventory(Decimal("25"), Decimal("25000"))
    receivables = {"total": Decimal("100"), "overdue_amount": Decimal("30")}
    args = (projection, profile, {"opening_cash_set": True}, receivables, inventory, Decimal("25"), Decimal("5"))
    result = evaluate(*args)
    assert result.status == status
    assert all(reason.code not in {"overdue_dues", "slow_stock", "weekly_bills"} for reason in result.reasons)
    if status != "healthy":
        breach = next(reason for reason in result.reasons if reason.code == "reserve_breach")
        assert breach.evidence["date"] == (AS_OF + dt.timedelta(days=first_day)).isoformat()
    missing = evaluate(projection, profile, {"opening_cash_set": False}, *args[3:])
    assert missing.status == "insufficient_data"


def test_worker_retries_then_sends_once_per_episode(monkeypatch):
    business = SimpleNamespace(id="business", name="Test shop", currency="BDT",
                               owner=SimpleNamespace(email="owner@example.test"))
    subscription = SimpleNamespace(business_id=business.id, sent_at=None)
    db = Mock()
    db.get.return_value = business
    alert = BusinessAlert(status="critical", as_of=AS_OF, limited_data=False, reasons=[])
    evaluate_business = Mock(return_value=alert)
    sender = Mock(side_effect=[smtplib.SMTPException, None, None])
    monkeypatch.setattr(alert_worker.alerts, "for_business", evaluate_business)
    monkeypatch.setattr(alert_worker.auth_email, "send_message", sender)
    monkeypatch.setattr(alert_worker.settings, "gmail_smtp_user", "sender@example.test")
    monkeypatch.setattr(alert_worker.settings, "gmail_from_email", "")
    monkeypatch.setattr(alert_worker.settings, "alert_dashboard_url", "https://example.test/#/dashboard")
    with pytest.raises(smtplib.SMTPException):
        alert_worker.check_business(db, subscription, AS_OF)
    assert subscription.sent_at is None
    alert_worker.check_business(db, subscription, AS_OF)
    alert_worker.check_business(db, subscription, AS_OF)
    assert sender.call_count == 2
    assert sender.call_args.args[0]["To"] == business.owner.email
    evaluate_business.return_value = alert.model_copy(update={"status": "watch"})
    alert_worker.check_business(db, subscription, AS_OF)
    assert subscription.sent_at is None
    evaluate_business.return_value = alert
    alert_worker.check_business(db, subscription, AS_OF)
    assert sender.call_count == 3
