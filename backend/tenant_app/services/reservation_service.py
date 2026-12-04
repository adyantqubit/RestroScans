"""Reservation workflow: optional email and WhatsApp confirmation notifications."""

import logging

from django.conf import settings
from django.core.mail import send_mail
from django.db import connection, transaction

from .whatsapp_service import send_reservation_confirmation

logger = logging.getLogger('custom_logger')

CONFIRMED = 'Confirm'


def notify_if_confirmed(reservation, previous_status):
    """Notify once when a booking transitions into Confirm.

    Notifications are best effort and never prevent reservation persistence.
    """
    if reservation.reservation_status != CONFIRMED or previous_status == CONFIRMED:
        return
    restaurant = getattr(getattr(connection, 'tenant', None), 'restaurant_name', None)
    restaurant_name = getattr(restaurant, 'restaurant_name', '') if restaurant else ''
    restaurant_info = {
        'name': restaurant_name,
        'phone': getattr(restaurant, 'mobile_number', '') if restaurant else '',
        'address': getattr(restaurant, 'address', '') if restaurant else '',
    }
    # Snapshot the data before the transaction commits; no DB queries in callbacks.
    details = {
        'id': reservation.pk,
        'name': reservation.name or '',
        'email': reservation.email or '',
        'phone': reservation.contact_number or '',
        'guests': reservation.number_of_person or '',
        'table': reservation.table_number or '- - -',
        'date': reservation.date.strftime('%d-%m-%Y') if reservation.date else '',
        'time': reservation.time.strftime('%I:%M %p') if reservation.time else '',
        'occasion': getattr(reservation, 'occasion', '') or '-',
    }
    transaction.on_commit(lambda: _send_confirmation(details, restaurant_info))


def _send_confirmation(details, restaurant):
    if details['email']:
        message = (
            f"Hello {details['name']},\n\n"
            'We are pleased to inform you that your booking has been confirmed.\n\n'
            f"Guest Name: {details['name']}\n"
            f"Number of Guests: {details['guests']}\n"
            f"Table Number: {details['table']}\n"
            f"Date: {details['date']}\n"
            f"Time: {details['time']}\n\n"
            f"Restaurant: {restaurant['name']}\n"
            f"Phone: {restaurant['phone']}\n"
            f"Address: {restaurant['address']}\n\n"
            'We look forward to welcoming you!'
        )
        try:
            send_mail('Reservation confirmation detail', message, settings.DEFAULT_FROM_EMAIL, [details['email']])
        except Exception:
            logger.exception('reservation confirmation email failed for reservation %s', details['id'])
    try:
        send_reservation_confirmation(
            phone=details['phone'],
            customer_name=details['name'],
            restaurant_name=restaurant['name'],
            date=details['date'],
            time=details['time'],
            guests=details['guests'],
            occasion=details['occasion'],
        )
    except Exception:
        logger.exception('reservation WhatsApp notification failed for reservation %s', details['id'])
