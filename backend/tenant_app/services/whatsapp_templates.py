"""Bulk WhatsApp templates owned by the RestroScans Meta account.

Restaurants fill the slots. They never supply a Meta phone id or token.
Template names live in the server environment, in this variable order.
"""

from django.conf import settings

KINDS = (
    {
        'id': 'offer',
        'label': 'Offer',
        'blurb': 'Share a discount or a special.',
        'name_env': 'WHATSAPP_OFFER_TEMPLATE_NAME',
        'language_env': 'WHATSAPP_OFFER_TEMPLATE_LANGUAGE',
        'slots': (
            {'key': 'customer_name', 'automatic': True},
            {'key': 'restaurant_name', 'label': 'Restaurant name', 'placeholder': 'Your restaurant', 'limit': 80},
            {'key': 'offer_title', 'label': 'Offer', 'placeholder': 'Lunch thali at 20% off', 'limit': 80},
            {'key': 'valid_until', 'label': 'Valid until', 'placeholder': '31/12/2026', 'limit': 40},
        ),
    },
    {
        'id': 'festival',
        'label': 'Festival',
        'blurb': 'Send a festival greeting.',
        'name_env': 'WHATSAPP_FESTIVAL_TEMPLATE_NAME',
        'language_env': 'WHATSAPP_FESTIVAL_TEMPLATE_LANGUAGE',
        'slots': (
            {'key': 'customer_name', 'automatic': True},
            {'key': 'restaurant_name', 'label': 'Restaurant name', 'placeholder': 'Your restaurant', 'limit': 80},
            {'key': 'festival_name', 'label': 'Festival', 'placeholder': 'Diwali', 'limit': 40},
            {'key': 'greeting', 'label': 'Greeting', 'placeholder': 'Warm wishes from all of us. We are open from 12 to 11.', 'limit': 200},
        ),
    },
    {
        'id': 'update',
        'label': 'Update',
        'blurb': 'Hours, a holiday, or any other short note.',
        'name_env': 'WHATSAPP_BROADCAST_TEMPLATE_NAME',
        'language_env': 'WHATSAPP_BROADCAST_TEMPLATE_LANGUAGE',
        'slots': (
            {'key': 'message', 'label': 'Message', 'placeholder': 'We are closed on Monday and open again from Tuesday noon.', 'limit': 480},
        ),
    },
)


def kind_by_id(kind_id):
    for kind in KINDS:
        if kind['id'] == kind_id:
            return kind
    return None


def _setting(name, default=''):
    return str(getattr(settings, name, default) or '').strip()


def account_ready():
    token = _setting('WHATSAPP_ACCESS_TOKEN')
    phone_id = _setting('WHATSAPP_PHONE_NUMBER_ID')
    return bool(getattr(settings, 'WHATSAPP_ENABLED', False) and token and phone_id.isdigit())


def template_name(kind):
    return _setting(kind['name_env'])


def template_language(kind):
    return _setting(kind['language_env'], 'en') or 'en'


def public_templates():
    """What the restaurant screen may see. No template names, tokens, or phone ids."""
    connected = account_ready()
    rows = []
    for kind in KINDS:
        rows.append({
            'id': kind['id'],
            'label': kind['label'],
            'blurb': kind['blurb'],
            'ready': connected and bool(template_name(kind)),
            'uses_customer_name': any(slot.get('automatic') for slot in kind['slots']),
            'slots': [
                {'key': slot['key'], 'label': slot['label'], 'placeholder': slot['placeholder'], 'limit': slot['limit']}
                for slot in kind['slots'] if not slot.get('automatic')
            ],
        })
    return rows


def clean_text(value, limit):
    text = ' '.join(str(value or '').split())
    if not text:
        raise ValueError('empty')
    if len(text) > limit:
        raise ValueError('long')
    return text


def parameter_values(kind, slots, customer_name='Guest'):
    """Body variables in the approved template order. Raises ValueError with a message."""
    if not isinstance(slots, dict):
        raise ValueError('Fill in the message details.')
    allowed = {slot['key'] for slot in kind['slots'] if not slot.get('automatic')}
    extra = set(slots) - allowed
    if extra:
        raise ValueError('This message type does not use those details.')
    name = ' '.join(str(customer_name or 'Guest').split())[:80] or 'Guest'
    values = []
    for slot in kind['slots']:
        if slot.get('automatic'):
            values.append(name)
            continue
        try:
            values.append(clean_text(slots.get(slot['key']), slot['limit']))
        except ValueError as exc:
            if str(exc) == 'long':
                raise ValueError(f'{slot["label"]} is too long.')
            raise ValueError(f'Enter {slot["label"].lower()}.')
    return values


def history_line(kind, slots):
    parts = [kind['label']]
    for slot in kind['slots']:
        if slot.get('automatic'):
            continue
        parts.append(' '.join(str(slots.get(slot['key']) or '').split()))
    return ' · '.join(part for part in parts if part)[:1000]
