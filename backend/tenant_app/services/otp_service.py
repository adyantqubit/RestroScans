"""Phone check for order confirmation.

Firebase phone sign-in sends the code. Django checks that Firebase ID token,
then issues the short-lived order token the rest of the order APIs expect.
"""

import logging
import time
from datetime import timedelta

import jwt
import requests
from cryptography.x509 import load_pem_x509_certificate
from django.conf import settings
from django.utils import timezone

logger = logging.getLogger('custom_logger')

_FIREBASE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
_firebase_cert_cache = {'expires': 0, 'keys': {}}


def _firebase_certs():
    now = time.time()
    if _firebase_cert_cache['keys'] and _firebase_cert_cache['expires'] > now:
        return _firebase_cert_cache['keys']
    response = requests.get(_FIREBASE_CERTS_URL, timeout=10)
    response.raise_for_status()
    max_age = 3600
    for part in response.headers.get('Cache-Control', '').split(','):
        part = part.strip()
        if part.startswith('max-age='):
            try:
                max_age = int(part.split('=', 1)[1])
            except ValueError:
                max_age = 3600
    _firebase_cert_cache['keys'] = response.json()
    _firebase_cert_cache['expires'] = now + max(60, max_age)
    return _firebase_cert_cache['keys']


def _firebase_public_key(cert_pem):
    """Google publishes an X.509 certificate. PyJWT 2.4 only accepts a public key."""
    data = cert_pem.encode('utf-8') if isinstance(cert_pem, str) else cert_pem
    return load_pem_x509_certificate(data).public_key()


def verify_firebase_order(phone, id_token, tenant_slug):
    """Issue an order token when Firebase has verified this phone."""
    phone = _clean_phone(phone)
    project_id = (getattr(settings, 'FIREBASE_PROJECT_ID', '') or '').strip()
    if not phone:
        return False, 'Enter a valid phone number.', None
    if not project_id or not id_token:
        return False, 'Phone verification is not configured.', None
    try:
        header = jwt.get_unverified_header(id_token)
        cert = _firebase_certs().get(header.get('kid'))
        if not cert:
            return False, 'OTP could not be checked. Try again.', None
        payload = jwt.decode(
            id_token,
            _firebase_public_key(cert),
            algorithms=['RS256'],
            audience=project_id,
            issuer='https://securetoken.google.com/' + project_id,
            leeway=10,
        )
    except Exception as exc:
        logger.warning('firebase phone token rejected: %s', exc)
        return False, 'OTP is wrong. Please try again.', None
    provider = (payload.get('firebase') or {}).get('sign_in_provider')
    if provider != 'phone' or _clean_phone(payload.get('phone_number')) != phone:
        return False, 'OTP does not match this phone number.', None
    token = jwt.encode(
        {
            'purpose': 'order_otp',
            'phone': phone,
            'tenant': tenant_slug,
            'exp': timezone.now() + timedelta(minutes=int(getattr(settings, 'OTP_TOKEN_MINUTES', 20))),
        },
        settings.SECRET_KEY,
        algorithm='HS256',
    )
    if isinstance(token, bytes):
        token = token.decode('utf-8')
    return True, 'OTP verified.', token


def order_token_is_valid(token, phone, tenant_slug, leeway_seconds=0, allow_expired=False):
    """True for an OTP token for ``phone``.

    ``leeway_seconds`` keeps a recently expired token usable. ``allow_expired``
    accepts any age, which is only for an order the guest already placed.
    Placing a new order never sets it, so an old token cannot start another order.
    """
    if not token:
        return False
    try:
        kwargs = {}
        if allow_expired:
            kwargs['options'] = {'verify_exp': False}
        payload = jwt.decode(
            token,
            settings.SECRET_KEY,
            algorithms=['HS256'],
            leeway=leeway_seconds,
            **kwargs,
        )
    except Exception:
        return False
    return (
        payload.get('purpose') == 'order_otp'
        and payload.get('phone') == _clean_phone(phone)
        and payload.get('tenant') == tenant_slug
    )


def _clean_phone(phone):
    digits = ''.join(ch for ch in str(phone or '') if ch.isdigit())
    if len(digits) < 10:
        return ''
    return digits[-10:]
