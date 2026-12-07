"""Item price helpers shared by order creation and order item updates."""

from django.apps import apps
from django.core.exceptions import ValidationError


def money(value):
    """Round to 2 decimals exactly like the original "{:.2f}" based calculations."""
    return round(float('{:.2f}'.format(value)), 2)


def parse_discount(raw):
    """Percent off an offered item, not the extra discount on a placed order.

    Offer.discount is free text (e.g. "10" or "10%"). Anything unparsable is no offer.

    A banner cannot take more than the whole line, so values above 100 count as 100.
    """
    if raw in (None, ''):
        return 0.0
    text = str(raw).strip().rstrip('%').strip()
    try:
        value = float(text)
    except (TypeError, ValueError):
        return 0.0
    if value < 0:
        return 0.0
    if value > 100:
        return 100.0
    return value


def offer_discount_for_item(item_id):
    OfferItem = apps.get_model('tenant_app', 'OfferItem')
    raw = OfferItem.objects.filter(
        item_name_id=item_id,
        offer_name__is_active=True,
    ).values_list('offer_name__discount', flat=True).first()
    return parse_discount(raw)


def unit_price(item, serving_size):
    price = item.price_half if serving_size == 'Half' else item.price_full
    if price is None:
        raise ValidationError({'serving_size': f'{item.name} has no {serving_size.lower()} price.'})
    return float(price)


def line_price(unit, quantity, discount):
    gross = float(unit) * float(quantity)
    return money(gross - float(gross / 100) * float(discount))
