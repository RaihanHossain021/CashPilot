from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

AUTH_EMAIL_OUTBOX: dict[tuple[str, str], str] = {}


def capture_auth_code(email: str, code: str, purpose: str) -> None:
    AUTH_EMAIL_OUTBOX[(purpose, email)] = code


def clear_auth_email_outbox() -> None:
    AUTH_EMAIL_OUTBOX.clear()


def verify_registered_email(client: TestClient, email: str) -> dict[str, Any]:
    normalized_email = email.strip().lower()
    code = AUTH_EMAIL_OUTBOX[("registration", normalized_email)]
    response = client.post(
        "/api/v1/auth/verify-email",
        json={"email": normalized_email, "code": code},
    )
    assert response.status_code == 200, response.text
    return response.json()


def register_verified_user(
    client: TestClient,
    email: str,
    password: str,
    name: str,
) -> dict[str, Any]:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "name": name},
    )
    assert response.status_code == 202, response.text
    return verify_registered_email(client, email)
