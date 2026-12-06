"""Optional Meta WhatsApp Cloud API reservation confirmation integration.

Never block reservation writes when WhatsApp is unconfigured or unavailable.
The Meta template must have exactly six BODY text variables in this order:
customer name, restaurant name, date, time, guest count, occasion.
"""

import logging
import re

import requests
from django.conf import settings

logger = logging.getLogger('custom_logger')


def _recipient(number):
    """Return E.164 digits (no '+') for the reservation's local mobile number."""
    digits = re.sub(r'\D', '', str(number or ''))
    country = re.sub(r'\D', '', str(getattr(settings, 'WHATSAPP_DEFAULT_COUNTRY_CODE', '91')))
    if len(digits) == 10 and country:
        return country + digits
    if digits.startswith(country) and len(digits) == len(country) + 10:
        return digits
    return None


def send_reservation_confirmation(*, phone, customer_name, restaurant_name, date, time, guests, occasion):
    """Best-effort template send. Returns True only if Meta accepted the request."""
    if not getattr(settings, 'WHATSAPP_ENABLED', False):
        return False
    token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', '').strip()
    phone_id = getattr(settings, 'WHATSAPP_PHONE_NUMBER_ID', '').strip()
    template = getattr(settings, 'WHATSAPP_TEMPLATE_NAME', '').strip()
    if not (token and phone_id and template):
        logger.warning('WhatsApp enabled but Cloud API credentials/template are missing; skipping')
        return False
    recipient = _recipient(phone)
    if not recipient:
        logger.warning('WhatsApp reservation confirmation skipped: invalid recipient number')
        return False
    version = getattr(settings, 'WHATSAPP_API_VERSION', 'v22.0').strip()
    if not re.fullmatch(r'v\d+\.\d+', version) or not phone_id.isdigit():
        logger.error('WhatsApp Cloud API configuration is invalid')
        return False
    fields = (customer_name, restaurant_name, date, time, guests, occasion)
    payload = {
        'messaging_product': 'whatsapp',
        'to': recipient,
        'type': 'template',
        'template': {
            'name': template,
            'language': {'code': getattr(settings, 'WHATSAPP_TEMPLATE_LANGUAGE', 'en_US')},
            'components': [{
                'type': 'body',
                'parameters': [{'type': 'text', 'text': str(value or '-')} for value in fields],
            }],
        },
    }
    try:
        response = requests.post(
            f'https://graph.facebook.com/{version}/{phone_id}/messages',
            headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'},
            json=payload,
            timeout=getattr(settings, 'WHATSAPP_TIMEOUT', 10),
        )
        response.raise_for_status()
        logger.info('WhatsApp reservation confirmation accepted by Meta')
        return True
    except requests.RequestException as exc:
        # Do not log the token, full request body, or customer number.
        logger.warning('WhatsApp reservation confirmation request failed (%s)', type(exc).__name__)
        return False


def broadcast_ready():
    """True when the general update template can carry a restaurant note."""
    from tenant_app.services.whatsapp_templates import account_ready, kind_by_id, template_name
    kind = kind_by_id('update')
    return bool(account_ready() and kind and template_name(kind))


def send_template(*, phone, template_name, language, values):
    """Send one approved platform template. values are BODY text variables, in order."""
    from tenant_app.services.whatsapp_templates import account_ready
    if not account_ready() or not str(template_name or '').strip():
        return False
    recipient = _recipient(phone)
    token = str(getattr(settings, 'WHATSAPP_ACCESS_TOKEN', '') or '').strip()
    phone_id = str(getattr(settings, 'WHATSAPP_PHONE_NUMBER_ID', '') or '').strip()
    version = str(getattr(settings, 'WHATSAPP_API_VERSION', 'v22.0')).strip()
    if not recipient or not re.fullmatch(r'v\d+\.\d+', version):
        return False
    payload = {
        'messaging_product': 'whatsapp',
        'to': recipient,
        'type': 'template',
        'template': {
            'name': str(template_name).strip(),
            'language': {'code': str(language or 'en').strip() or 'en'},
            'components': [{
                'type': 'body',
                'parameters': [{'type': 'text', 'text': str(value or '-')} for value in values],
            }],
        },
    }
    try:
        response = requests.post(
            f'https://graph.facebook.com/{version}/{phone_id}/messages',
            headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'},
            json=payload,
            timeout=getattr(settings, 'WHATSAPP_TIMEOUT', 10),
        )
        response.raise_for_status()
        return True
    except requests.RequestException as exc:
        logger.warning('WhatsApp template request failed (%s)', type(exc).__name__)
        return False


def send_broadcast(*, phone, message):
    """Send the restaurant's text through the approved update template.

    The template must have one BODY text variable: the message.
    """
    from tenant_app.services.whatsapp_templates import kind_by_id, template_language, template_name
    kind = kind_by_id('update')
    if kind is None or not broadcast_ready():
        return False
    text = ' '.join(str(message or '').split())[:480] or '-'
    return send_template(
        phone=phone,
        template_name=template_name(kind),
        language=template_language(kind),
        values=[text],
    )


def send_invoice_ready(*, phone, customer_name, restaurant_name, invoice_url, order_number):
    """Send invoice template. Expected: 3 body variables + dynamic URL button.

    Template BODY: customer_name, restaurant_name, order_number.
    Template URL button: https://<tenant-domain>/api/v1/invoice/share/{{1}}/
    Set WHATSAPP_INVOICE_BUTTON_BASE_URL to that exact approved URL prefix
    (ending in /invoice/share/). No send if the approved button cannot match.
    """
    from urllib.parse import urlsplit
    if not getattr(settings, 'WHATSAPP_ENABLED', False):
        return False
    token = str(getattr(settings, 'WHATSAPP_ACCESS_TOKEN', '') or '').strip()
    phone_id = str(getattr(settings, 'WHATSAPP_PHONE_NUMBER_ID', '') or '').strip()
    template = str(getattr(settings, 'WHATSAPP_INVOICE_TEMPLATE_NAME', '') or '').strip()
    button_base = str(getattr(settings, 'WHATSAPP_INVOICE_BUTTON_BASE_URL', '') or '').strip()
    recipient = _recipient(phone)
    if not (token and phone_id.isdigit() and template and recipient and button_base):
        logger.info('Invoice WhatsApp skipped: configuration or customer number missing')
        return False
    if not invoice_url.startswith(button_base) or not button_base.startswith('https://'):
        logger.warning('Invoice WhatsApp skipped: invoice link does not match template button prefix')
        return False
    suffix = invoice_url[len(button_base):]
    if not suffix or '/' in suffix.rstrip('/'):
        logger.warning('Invoice WhatsApp skipped: unexpected invoice URL suffix')
        return False
    suffix = suffix.rstrip('/')
    version = str(getattr(settings, 'WHATSAPP_API_VERSION', 'v22.0')).strip()
    if not re.fullmatch(r'v\d+\.\d+', version):
        return False
    payload = {
        'messaging_product': 'whatsapp', 'to': recipient, 'type': 'template',
        'template': {
            'name': template,
            'language': {'code': getattr(settings, 'WHATSAPP_INVOICE_TEMPLATE_LANGUAGE', 'en')},
            'components': [
                {'type': 'body', 'parameters': [
                    {'type': 'text', 'text': str(value or '-')} for value in (customer_name, restaurant_name, order_number)
                ]},
                {'type': 'button', 'sub_type': 'url', 'index': '0', 'parameters': [
                    {'type': 'text', 'text': suffix}
                ]},
            ],
        },
    }
    try:
        response = requests.post(
            f'https://graph.facebook.com/{version}/{phone_id}/messages',
            headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'},
            json=payload, timeout=getattr(settings, 'WHATSAPP_TIMEOUT', 10),
        )
        response.raise_for_status()
        logger.info('Invoice WhatsApp accepted by Meta')
        return True
    except requests.RequestException as exc:
        logger.warning('Invoice WhatsApp request failed (%s)', type(exc).__name__)
        return False
