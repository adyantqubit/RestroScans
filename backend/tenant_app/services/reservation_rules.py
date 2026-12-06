"""Table bookings cannot overlap, and a party cannot exceed the table's seats."""

from django.core.exceptions import ValidationError

from ..models import DiningTable, Reservation


def party_size(value):
    text = str(value or '').strip()
    if not text.isdigit() or int(text) < 1:
        raise ValidationError({'number_of_person': 'Enter how many guests are coming.'})
    return int(text)


def enforce_reservation(reservation):
    """Reject a second booking of the same table at the same date and time.

    A request with no table is still a request. The clash starts once a table is chosen.
    """
    guests = party_size(reservation.number_of_person)
    table_name = (reservation.table_number or '').strip()
    if not table_name:
        return

    if not reservation.date or not reservation.time:
        raise ValidationError({'table_number': 'Choose a date and time before assigning a table.'})

    tables = list(DiningTable.objects.filter(name__iexact=table_name, is_active=True))
    if tables and all(guests > table.seats for table in tables):
        seats = max(table.seats for table in tables)
        raise ValidationError({
            'number_of_person': 'This table seats %s. This booking is for %s.' % (seats, guests),
        })

    booked = Reservation.objects.filter(
        table_number__iexact=table_name,
        date=reservation.date,
        time=reservation.time,
    )
    if reservation.pk:
        booked = booked.exclude(pk=reservation.pk)
    if booked.exists():
        raise ValidationError({'table_number': 'This table is already booked at that time.'})
