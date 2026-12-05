"""Run one check of opted-in businesses. Schedule with the deployment's job runner."""

import datetime as dt
import logging
import smtplib
from email.message import EmailMessage
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import SessionLocal
from app.models import AlertEmailSubscription, Business
from app.schemas import BusinessAlert
from app.seed import GROCERY_DEMO_EMAIL
from app.services import alerts, auth_email

logger = logging.getLogger(__name__)


def build_email(business: Business, alert: BusinessAlert) -> EmailMessage:
    message = EmailMessage()
    message["From"] = settings.gmail_from_email.strip() or settings.gmail_smtp_user.strip()
    message["To"] = business.owner.email
    message["Subject"] = "CashPilot: Critical cash alert"
    currency = business.currency
    lines = [f"CashPilot detected critical conditions for {business.name} on {alert.as_of}."]
    for reason in alert.reasons:
        e = reason.evidence
        if reason.code == "negative_cash":
            lines.append(f"Projected cash first falls below zero on {e['date']} ({e['amount']} {currency}). "
                         f"The 14-day low is {e['lowest_amount']} {currency} on {e['lowest_date']}, "
                         f"{e['gap_vs_reserve']} {currency} below reserve.")
            if "outflow_amount" in e:
                lines.append(f"One forecast payment is {e['outflow_amount']} {currency} on {e['outflow_date']}.")
        elif reason.code == "cash_below_reserve":
            lines.append(f"Cash today is {e['cash']} {currency}, below the {e['reserve']} {currency} reserve.")
        elif reason.code == "reserve_breach" and reason.severity == "critical":
            lines.append(f"Projected cash on {e['date']} is {e['cash']} {currency}, below the "
                         f"{e['reserve']} {currency} reserve.")
        elif reason.code == "readiness":
            lines.append(f"{e['count']} readiness indicators are red.")
    if alert.limited_data:
        lines.append("The forecast uses limited transaction history.")
    lines.append(f"Review the reasons and possible next steps in CashPilot: {settings.alert_dashboard_url}")
    lines.append("Manage these emails in Business Profile.")
    message.set_content("\n\n".join(lines))
    return message


def check_business(db: Session, subscription: AlertEmailSubscription, as_of: dt.date) -> None:
    business = db.get(Business, subscription.business_id)
    if business is None or business.owner.email == GROCERY_DEMO_EMAIL:
        return
    alert = alerts.for_business(db, business.id, as_of)
    if alert.status in ("healthy", "watch"):
        subscription.sent_at = None
    elif alert.status == "critical" and subscription.sent_at is None:
        auth_email.send_message(build_email(business, alert))
        subscription.sent_at = dt.datetime.now(dt.timezone.utc)


def main() -> int:
    logging.basicConfig(level=logging.INFO)
    dashboard_url = urlsplit(settings.alert_dashboard_url)
    if not auth_email.is_configured() or dashboard_url.scheme not in ("http", "https") or not dashboard_url.netloc:
        logger.error("Configure Gmail SMTP and ALERT_DASHBOARD_URL before running the alert job.")
        return 1
    as_of = dt.date.today()
    with SessionLocal() as db:
        business_ids = db.scalars(select(AlertEmailSubscription.business_id)
                                  .where(AlertEmailSubscription.enabled.is_(True))).all()

    failed = False
    for business_id in business_ids:
        try:
            with SessionLocal.begin() as db:
                subscription = db.scalar(
                    select(AlertEmailSubscription).where(
                        AlertEmailSubscription.business_id == business_id,
                        AlertEmailSubscription.enabled.is_(True),
                    ).with_for_update(skip_locked=True)
                )
                if subscription is not None:
                    check_business(db, subscription, as_of)
        except (smtplib.SMTPException, OSError):
            failed = True
            logger.warning("Alert delivery failed for business %s. Will retry on the next run.", business_id)
        except Exception:
            failed = True
            logger.exception("Alert check failed for business %s.", business_id)
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
