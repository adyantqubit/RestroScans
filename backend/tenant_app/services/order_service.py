"""Order creation from the customer / staff cart."""

import re
import zlib

from django.db import connection
from rest_framework.exceptions import ValidationError

from ..models import CustomerDetail, Item, Order, OrderItem, Waiter
from ..serializers import CustomerDetailSerializer, OrderItemSerializer, OrderSerializer
from .pricing import line_price, money, offer_discount_for_item, unit_price

FIRST_ORDER_NUMBER = 100001
SERVE_SIZES = {'Half Plate': 'Half', 'Full Plate': 'Full'}


def lock_order_numbers():
    """Serialise order-number generation for this restaurant until the transaction ends."""
    key = zlib.crc32(f'order-number:{connection.schema_name}'.encode('utf-8'))
    with connection.cursor() as cursor:
        cursor.execute('SELECT pg_advisory_xact_lock(%s)', [key])


def orderNoGeneration(tenant):
    prefix = tenant[:3]
    last = Order.objects.order_by('-id').values_list('order_id', flat=True).first()
    if last is None:
        return prefix + str(FIRST_ORDER_NUMBER)
    return prefix + str(int(last[3:9]) + 1)


def _cart_items(cart_lines):
    """Catalogue items for the cart, keyed by the id exactly as the client sent it."""
    found = {str(pk): item for pk, item in Item.objects.in_bulk([line['id'] for line in cart_lines]).items()}
    missing = [line['id'] for line in cart_lines if str(line['id']) not in found]
    if missing:
        raise Item.DoesNotExist(f'Items not found: {missing}')
    if any(
        not found[str(line['id'])].is_active or not found[str(line['id'])].kitchen_available
        for line in cart_lines
    ):
        raise ValidationError('One or more menu items are currently unavailable.')
    return {line['id']: found[str(line['id'])] for line in cart_lines}


def _serving_size(cart):
    return SERVE_SIZES.get(cart.get('serve_size'), 'Full')


def cart_line_price(item, serving_size, quantity):
    return line_price(unit_price(item, serving_size), quantity, offer_discount_for_item(item.id))


def orderCreation(tenant, request):
    data = request.data
    items = _cart_items(data['cart'])
    sub_total = sum(
        cart_line_price(items[cart['id']], _serving_size(cart), cart['quantity']) for cart in data['cart']
    )
    order_data = {
        'order_id': orderNoGeneration(tenant),
        'customer_id': CustomerDetail.objects.get(contact_number=data['contact_number']).id,
        'table_number': data['table_number'],
        'dining_table': data.get('dining_table') or None,
        'sub_total': money(sub_total),
        'order_status': 'Placed',
        'payment_mode': 'Cash',
        'customer_name': data['name'],
        'customer_email': data['email'],
        'order_created_by': data['order_created_by'],
    }
    waiter_number = data.get('waiter_contact_number') or ''
    if waiter_number:
        waiter = Waiter.objects.filter(contact_number=waiter_number).first()
        if waiter is not None:
            order_data['waiter_contact_number'] = waiter_number
            order_data['waiter_name'] = waiter.name

    serializer = OrderSerializer(data=order_data)
    serializer.is_valid(raise_exception=True)
    return {'order_obj': serializer.save(), 'orderSerializer': serializer}


def _cart_note(cart):
    note = cart.get('special_instructions') or ''
    if not isinstance(note, str) or len(note) > 300:
        raise ValidationError({'special_instructions': 'Use a maximum of 300 characters.'})
    return note.strip()


def _new_item_row(order, item, cart, serving_size):
    return {
        'item_id': item.id,
        'order_id': order.id,
        'item': (cart.get('name') or item.name or '').strip() or item.name,
        'serving_size': serving_size,
        'quantity': cart['quantity'],
        'price': cart_line_price(item, serving_size, cart['quantity']),
        'item_status': 'Pending',
        'special_instructions': _cart_note(cart),
    }


def orderItemsCreation(request, order_obj):
    """Add the cart to an order.

    When the request names an existing order (``orders``), a cart line for an item and size that is
    still Pending on that order increases its quantity instead of adding a new row.
    """
    data = request.data
    items = _cart_items(data['cart'])
    merge = 'orders' in data
    pending = OrderItem.objects.filter(order_id__order_id=data['orders'], item_status='Pending') if merge else None

    new_rows = []
    updated = []
    for cart in data['cart']:
        item = items[cart['id']]
        serving_size = _serving_size(cart)
        existing = pending.filter(item_id=item.id, serving_size=serving_size, special_instructions=_cart_note(cart)).first() if merge else None
        if existing is None:
            new_rows.append(_new_item_row(order_obj, item, cart, serving_size))
            continue
        quantity = cart['quantity'] + existing.quantity
        serializer = OrderItemSerializer(existing, data={
            **cart,
            'serving_size': serving_size,
            'quantity': quantity,
            'price': cart_line_price(item, serving_size, quantity),
        }, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        updated.append(serializer)

    created = OrderItemSerializer(data=new_rows, many=True)
    created.is_valid(raise_exception=True)
    created.save()
    if merge:
        return {'orderItemSerializer': updated + [created]}
    return {'orderItemSerializer': created}


def table_location_label(name, floor_name):
    return '%s · %s' % (floor_name, name) if floor_name else 'Direct · %s' % name


def _compact(value):
    return re.sub(r'[^a-z0-9]', '', str(value or '').lower())


def _floor_key(floor_name):
    compact = _compact(floor_name)
    if not compact or compact in ('ground', 'groundfloor', 'gf', 'gfloor'):
        return 'ground'
    for word, key in (
        ('first', 'first'), ('1st', 'first'),
        ('second', 'second'), ('2nd', 'second'),
        ('third', 'third'), ('3rd', 'third'),
        ('fourth', 'fourth'), ('4th', 'fourth'),
    ):
        if word in compact:
            return key
    return compact


def _split_floor_and_table(text):
    plain = re.fullmatch(r'(?:t|table\s*)?([1-9]\d*)', text.strip(), re.I)
    if plain:
        return None, plain.group(1)
    match = re.search(r'(?:t|table\s*)?([1-9]\d*)\s*$', text.strip(), re.I)
    if not match:
        return None, None
    head = text[:match.start()].strip(' ·-')
    return (_floor_key(head) if head else None), match.group(1)


def _ambiguous_table_message(rows):
    sample = ', '.join(
        table_location_label(row.name, getattr(row, 'floor_name', '') or '') for row in rows[:4]
    )
    return 'That table is on more than one floor. Use the full location, for example %s.' % sample


def pick_table(raw, rows):
    """Match a typed table to one active row.

    ``rows`` are objects with ``name`` and ``floor_name`` (blank when the table has no floor).
    A counter or takeaway label that matches nothing returns ``(None, None)``.
    """
    text = str(raw or '').strip()
    if not text:
        return None, 'Enter a table number.'
    active = [row for row in rows if getattr(row, 'is_active', True)]

    def label(row):
        return table_location_label(row.name, getattr(row, 'floor_name', '') or '')

    by_label = [row for row in active if label(row).lower() == text.lower()]
    if len(by_label) == 1:
        return by_label[0], None
    by_name = [row for row in active if str(row.name).lower() == text.lower()]
    if len(by_name) == 1:
        return by_name[0], None
    if len(by_name) > 1:
        return None, _ambiguous_table_message(by_name)

    floor_hint, number = _split_floor_and_table(text)
    if number:
        expected = {number, 't%s' % number, 'table%s' % number}
        hits = [row for row in active if _compact(row.name) in expected]
        if floor_hint:
            hits = [
                row for row in hits
                if _floor_key(getattr(row, 'floor_name', '')) == floor_hint
            ]
        if len(hits) == 1:
            return hits[0], None
        if len(hits) > 1:
            return None, _ambiguous_table_message(hits)
        if floor_hint:
            return None, 'This table was not found. Include the floor, for example Ground Floor · T1.'
    return None, None


def resolve_dining_table(raw):
    """Load active tables and match ``raw``. ``(None, None)`` means it is not a dining table."""
    from ..models import DiningTable

    rows = []
    for row in DiningTable.objects.select_related('floor').filter(is_active=True):
        if row.floor_id and not row.floor.is_active:
            continue
        row.floor_name = row.floor.name if row.floor_id else ''
        rows.append(row)
    return pick_table(raw, rows)


def table_has_open_order(row):
    """True while this table still has an order that is not paid or cancelled."""
    from django.db.models import Q

    label = table_location_label(row.name, row.floor.name if getattr(row, 'floor_id', None) else getattr(row, 'floor_name', ''))
    return Order.objects.filter(
        Q(dining_table_id=row.pk) | Q(table_number__iexact=label)
    ).exclude(order_status__in=('Completed', 'Cancelled', 'Delivered')).exclude(
        payment_status__in=('Completed', 'Paid')
    ).exists()


def validateTable(table_number):
    """A real dining table is free when it has no open order. Unknown labels are not exclusive."""
    row, error = resolve_dining_table(table_number)
    if error or row is None:
        return error is None
    if getattr(row, 'staff_status', 'available') in ('unavailable', 'reserved'):
        return False
    return not table_has_open_order(row)


def responseDataCreation(order, orderItems, cutomer, setting):
    return {
        'customer': CustomerDetailSerializer(cutomer).data,
        'order_details': order,
        'order_items': orderItems,
        'setting_data': setting,
    }
