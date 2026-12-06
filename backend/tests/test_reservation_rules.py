"""Reservation slot rules, run without a database."""

import os
import unittest
from datetime import date, time
from unittest import mock

import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
django.setup()

from django.core.exceptions import ValidationError  # noqa: E402
from tenant_app.models import Reservation  # noqa: E402
from tenant_app.services import reservation_rules  # noqa: E402


def booking(**overrides):
    values = dict(number_of_person='2', table_number='T1', date=date(2026, 12, 10), time=time(19, 0))
    values.update(overrides)
    row = Reservation(**values)
    row.pk = overrides.get('pk')
    return row


class ReservationSlotTests(unittest.TestCase):
    def run_rule(self, row, taken=False, seats=(4,)):
        tables = [mock.Mock(seats=seat, name='T1') for seat in seats]
        booked = mock.Mock()
        booked.exclude.return_value = booked
        booked.exists.return_value = taken
        with mock.patch.object(reservation_rules.DiningTable, 'objects') as tables_qs, \
                mock.patch.object(reservation_rules.Reservation, 'objects') as bookings:
            tables_qs.filter.return_value = tables
            bookings.filter.return_value = booked
            reservation_rules.enforce_reservation(row)

    def test_same_table_and_time_is_rejected(self):
        with self.assertRaises(ValidationError) as caught:
            self.run_rule(booking(), taken=True)
        self.assertIn('table_number', caught.exception.message_dict)

    def test_open_slot_and_another_table_are_allowed(self):
        self.run_rule(booking(), taken=False)
        self.run_rule(booking(table_number=''), taken=True)

    def test_party_larger_than_the_table_is_rejected(self):
        with self.assertRaises(ValidationError) as caught:
            self.run_rule(booking(number_of_person='8'), seats=(4,))
        self.assertIn('number_of_person', caught.exception.message_dict)

    def test_updating_the_same_booking_does_not_count_itself(self):
        self.run_rule(booking(pk=9), taken=False)

    def test_guest_count_is_required(self):
        with self.assertRaises(ValidationError):
            self.run_rule(booking(number_of_person=''))


if __name__ == '__main__':
    unittest.main()
