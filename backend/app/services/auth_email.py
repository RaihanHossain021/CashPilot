from __future__ import annotations

import smtplib
import ssl
from email.message import EmailMessage

from app.config import settings


def is_configured() -> bool:
    return bool(settings.gmail_smtp_user.strip() and settings.gmail_app_password.strip())


def send_auth_code_email(recipient: str, code: str, purpose: str) -> None:
    if not is_configured():
        raise RuntimeError("Gmail SMTP is not configured")

    if purpose == "registration":
        subject = "Verify your CashPilot account"
        action = "verify your email address"
    elif purpose == "password_reset":
        subject = "Reset your CashPilot password"
        action = "reset your password"
    else:
        raise ValueError(f"Unsupported auth email purpose: {purpose}")

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = settings.gmail_from_email.strip() or settings.gmail_smtp_user.strip()
    message["To"] = recipient
    message.set_content(
        f"Use this code to {action}:\n\n"
        f"{code}\n\n"
        f"This code expires in {settings.email_code_expiry_minutes} minutes. "
        "If you did not request it, you can ignore this email."
    )
    send_message(message)


def send_message(message: EmailMessage) -> None:
    if not is_configured():
        raise RuntimeError("Gmail SMTP is not configured")
    with smtplib.SMTP(settings.gmail_smtp_host, settings.gmail_smtp_port, timeout=20) as smtp:
        smtp.ehlo()
        smtp.starttls(context=ssl.create_default_context())
        smtp.ehlo()
        smtp.login(settings.gmail_smtp_user.strip(), settings.gmail_app_password.strip())
        smtp.send_message(message)
