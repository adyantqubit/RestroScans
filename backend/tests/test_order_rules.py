"""Order pricing / loyalty rules, run without a database."""

import os
import unittest
from types import SimpleNamespace
from unittest import mock

import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
django.setup()

from django.core.exceptions import ValidationError  # noqa: E402
from django.db import models  # noqa: E402
from tenant_app import models as tm  # noqa: E402
from tenant_app.services import order_rules  # noqa: E402
from tenant_app.services.order_board import service_columns
from tenant_app.services.order_rules import enforce_status_transition
from tenant_app.services.order_service import cart_line_price, pick_table  # noqa: E402
from tenant_app.services.pricing import line_price, offer_discount_for_item, parse_discount  # noqa: E402

RUPEES = 'Discount in (₹)'
PERCENT = 'Discount in (%)'


def make_setting(**overrides):
    values = dict(allow_loyality_points=False, per_loyality_point_value=0, amount_for_single_loyality_point=0,
                  discount_in=RUPEES, cgst=2.5, sgst=2.5)
    values.update(overrides)
    return SimpleNamespace(**values)


class OrderSaveRulesTests(unittest.TestCase):
    def save(self, setting, initial=None, points=0, **fields):
        values = dict(id=7, order_id='ABC1', sub_total=333.33, discount_rupees=0.0, discount_percentage=0.0,
                      loyality_point_price=0.0, loyality_point_status='not used', apply_loyality_point=0,
                      order_status='Placed', payment_status='Pending', table_number='1', final_amount=0.0)
        values.update(fields)
        order = tm.Order(**values)
        order.customer_id = tm.CustomerDetail(id=1, contact_number='9999999999', loyality_points=points)
        if initial is not None:
            order._initial_values.update(initial)

        self.customer_saves = []
        customers = mock.MagicMock()
        customers.select_for_update.return_value.get.return_value = order.customer_id

        def remember_save(*args, **kwargs):
            self.customer_saves.append((order.customer_id.loyality_points, kwargs.get('update_fields')))

        order.customer_id.save = remember_save
        settings_manager = mock.MagicMock()
        settings_manager.first.return_value = setting
        with mock.patch.object(models.Model, 'save', lambda *a, **k: None), \
                mock.patch.object(tm.Setting, 'objects', settings_manager), \
                mock.patch.object(tm.CustomerDetail, 'objects', customers), \
                mock.patch.object(tm.OrderItem, 'objects', mock.MagicMock()):
            order.save()
        return order

    def test_plain_totals_with_taxes(self):
        order = self.save(make_setting(), sub_total=100.0)
        self.assertEqual((order.total, order.cgst, order.sgst, order.final_amount), (100.0, 2.5, 2.5, 105.0))

    def test_rupee_discount_on_existing_order(self):
        order = self.save(make_setting(discount_in=RUPEES), discount_rupees=10.0)
        self.assertEqual(order.discount_percentage, 3.0)
        self.assertEqual((order.total, order.cgst, order.sgst, order.final_amount), (323.33, 8.08, 8.08, 339.49))

    def test_percent_discount_on_existing_order(self):
        order = self.save(make_setting(discount_in=PERCENT), sub_total=200.0, discount_percentage=10.0)
        self.assertEqual(order.discount_rupees, 20.0)
        self.assertEqual((order.total, order.final_amount), (180.0, 189.0))

    def test_new_order_ignores_discount_in_totals(self):
        order = self.save(make_setting(discount_in=RUPEES), id=None, sub_total=200.0, discount_rupees=50.0)
        self.assertEqual((order.total, order.final_amount), (200.0, 210.0))

    def test_zero_subtotal_with_discount_falls_back_to_plain_totals(self):
        order = self.save(make_setting(discount_in=RUPEES), sub_total=0.0, discount_rupees=10.0)
        self.assertEqual((order.total, order.final_amount), (0.0, 0.0))

    def test_without_settings_totals_are_untouched(self):
        order = self.save(None, total=11.0, final_amount=13.0)
        self.assertEqual((order.total, order.final_amount), (11.0, 13.0))

    def test_pending_order_previews_loyalty_without_taking_points(self):
        setting = make_setting(allow_loyality_points=True, per_loyality_point_value=2)
        order = self.save(setting, points=20, apply_loyality_point=5, initial={'apply_loyality_point': 5})
        self.assertEqual(order.loyality_point_price, 10.0)
        self.assertEqual(order.loyality_point_status, 'is used')
        self.assertEqual(order.customer_id.loyality_points, 20)
        self.assertEqual(self.customer_saves, [])

    def test_completed_order_earns_points_once(self):
        setting = make_setting(allow_loyality_points=True, amount_for_single_loyality_point=100)
        order = self.save(setting, points=4, payment_status='Completed', final_amount=350.0,
                          initial={'payment_status': 'Pending'})
        self.assertTrue(order.loyality_point_calculated)
        self.assertEqual(self.customer_saves, [(7, ['loyality_points'])])
        self.assertTrue(order.send_notifications_on_payment_update)
        self.assertIsNotNone(order.payment_confirmation_date_time)

    def test_partial_save_still_writes_loyalty_settlement(self):
        setting = make_setting(allow_loyality_points=True, amount_for_single_loyality_point=100)
        values = dict(id=7, order_id='ABC1', sub_total=100.0, discount_rupees=0.0, discount_percentage=0.0,
                      loyality_point_price=0.0, loyality_point_status='not used', apply_loyality_point=0,
                      order_status='Served', payment_status='Completed', table_number='1', final_amount=100.0)
        order = tm.Order(**values)
        order.customer_id = tm.CustomerDetail(id=1, contact_number='9999999999', loyality_points=4)
        order._initial_values.update({'payment_status': 'Pending'})
        order.customer_id.save = lambda *args, **kwargs: None
        captured = {}

        def capture(this, *args, **kwargs):
            captured.update(kwargs)

        settings_manager = mock.MagicMock()
        settings_manager.first.return_value = setting
        customers = mock.MagicMock()
        customers.select_for_update.return_value.get.return_value = order.customer_id
        with mock.patch.object(models.Model, 'save', capture), \
                mock.patch.object(tm.Setting, 'objects', settings_manager), \
                mock.patch.object(tm.CustomerDetail, 'objects', customers), \
                mock.patch.object(tm.OrderItem, 'objects', mock.MagicMock()):
            order.save(update_fields=['payment_status'])
        self.assertIn('loyality_point_calculated', captured['update_fields'])
        self.assertIn('final_amount', captured['update_fields'])
        self.assertTrue(order.loyality_point_calculated)

    def test_status_and_table_change_flags(self):
        order = self.save(make_setting(), order_status='Confirm', table_number='5',
                          initial={'order_status': 'Placed', 'table_number': '1'})
        self.assertTrue(order.send_notifications_on_order_update)
        self.assertTrue(order.send_notification_on_tableNum_update)
        self.assertFalse(order.send_notifications_on_payment_update)


class OrderValidationTests(unittest.TestCase):
    def order(self, points=5, **fields):
        order = tm.Order(order_id='A', **fields)
        order.customer_id = tm.CustomerDetail(id=1, contact_number='1', loyality_points=points)
        return order

    def test_cancelled_order_needs_reason(self):
        with self.assertRaises(ValidationError):
            order_rules.validate_order(self.order(order_status='Cancelled', cancel_reason=''))

    def test_paid_order_cannot_get_discount(self):
        with self.assertRaises(ValidationError):
            order_rules.validate_order(self.order(payment_status='Paid', discount_rupees=5.0))
        with self.assertRaises(ValidationError):
            order_rules.validate_order(self.order(payment_status='Completed', discount_rupees=5.0))

    def test_settled_order_cannot_apply_more_points(self):
        with self.assertRaises(ValidationError):
            order_rules.validate_order(self.order(payment_status='Paid', apply_loyality_point=1))
        with self.assertRaises(ValidationError):
            order_rules.validate_order(self.order(payment_status='Completed', apply_loyality_point=1))

    def test_cannot_apply_more_points_than_balance(self):
        with self.assertRaises(ValidationError):
            order_rules.validate_order(self.order(apply_loyality_point=10))

    def test_valid_order_passes(self):
        order_rules.validate_order(self.order(apply_loyality_point=3))


class PricingTests(unittest.TestCase):
    def test_line_price_applies_offer_percentage(self):
        self.assertEqual(line_price(120, 2, 10), 216.0)

    def test_unparsable_discount_counts_as_zero(self):
        self.assertEqual(parse_discount('10'), 10.0)
        self.assertEqual(parse_discount('10%'), 10.0)
        self.assertEqual(parse_discount('150'), 100.0)
        self.assertEqual(parse_discount(''), 0.0)
        self.assertEqual(parse_discount('ten'), 0.0)


class OfferApplicationTests(unittest.TestCase):
    def test_banner_text_reaches_the_cart_line(self):
        rows = mock.Mock()
        rows.values_list.return_value.first.return_value = '10%'
        with mock.patch('tenant_app.services.pricing.apps.get_model') as get_model:
            get_model.return_value.objects.filter.return_value = rows
            self.assertEqual(offer_discount_for_item(4), 10.0)

        item = SimpleNamespace(id=4, name='Paneer Tikka', price_full=200, price_half=120)
        with mock.patch('tenant_app.services.order_service.offer_discount_for_item', return_value=10.0):
            self.assertEqual(cart_line_price(item, 'Full', 2), 360.0)
            self.assertEqual(cart_line_price(item, 'Half', 1), 108.0)

        with mock.patch('tenant_app.services.order_service.offer_discount_for_item', return_value=0.0):
            self.assertEqual(cart_line_price(item, 'Full', 2), 400.0)


class FloorBoardTests(unittest.TestCase):
    def test_cooked_orders_stay_on_the_floor(self):
        def pair(status, payment, number):
            return SimpleNamespace(order_status=status, payment_status=payment), {'id': number}

        board = service_columns([
            pair('Placed', 'Pending', 1),
            pair('Confirm', 'Pending', 2),
            pair('Cooked', 'Pending', 3),
            pair('Served', 'Pending', 4),
            pair('Cooked', 'Paid', 5),
            pair('Cancelled', 'Pending', 6),
        ])
        self.assertEqual([row['id'] for row in board['todays_cooked_orders']], [3])
        self.assertEqual([row['id'] for row in board['todays_pending_orders']], [2])
        self.assertEqual([row['id'] for row in board['todays_served_orders']], [4])
        self.assertEqual([row['id'] for row in board['todays_paid_orders']], [5])
        self.assertNotIn(3, [row['id'] for row in board['todays_pending_orders']])
        self.assertNotIn(3, [row['id'] for row in board['todays_served_orders']])


class StatusTransitionTests(unittest.TestCase):
    def order(self, current, previous, payment='Pending', pk=7):
        order = tm.Order(order_status=current, payment_status=payment)
        order.pk = pk
        order._initial_values['order_status'] = previous
        return order

    def test_placed_can_be_accepted_and_cannot_skip_to_served(self):
        enforce_status_transition(self.order('Confirm', 'Placed'))
        with self.assertRaises(ValidationError):
            enforce_status_transition(self.order('Served', 'Placed'))

    def test_confirm_can_be_served_or_cooked(self):
        enforce_status_transition(self.order('Served', 'Confirm'))
        enforce_status_transition(self.order('Cooked', 'Confirm'))

    def test_paid_order_cannot_be_cancelled(self):
        with self.assertRaises(ValidationError):
            enforce_status_transition(self.order('Cancelled', 'Served', payment='Paid'))

    def test_extra_dishes_can_return_an_open_order_to_placed(self):
        enforce_status_transition(self.order('Placed', 'Confirm'))
        enforce_status_transition(self.order('Placed', 'Served'))
        with self.assertRaises(ValidationError):
            enforce_status_transition(self.order('Placed', 'Served', payment='Paid'))

    def test_new_order_must_start_placed(self):
        fresh = tm.Order(order_status='Served')
        fresh.pk = None
        with self.assertRaises(ValidationError):
            enforce_status_transition(fresh)


class PickTableTests(unittest.TestCase):
    def rows(self):
        return [
            SimpleNamespace(name='T1', floor_name='Ground Floor', is_active=True),
            SimpleNamespace(name='T1', floor_name='First Floor', is_active=True),
            SimpleNamespace(name='T2', floor_name='Ground Floor', is_active=True),
        ]

    def test_full_location_and_floor_hint_match_one_table(self):
        rows = self.rows()
        chosen, error = pick_table('Ground Floor · T1', rows)
        self.assertIsNone(error)
        self.assertEqual(chosen.floor_name, 'Ground Floor')
        chosen, error = pick_table('first floor 1', rows)
        self.assertEqual(chosen.floor_name, 'First Floor')
        chosen, error = pick_table('2', rows)
        self.assertEqual(chosen.name, 'T2')

    def test_bare_number_on_two_floors_is_rejected_and_parcel_is_not_a_table(self):
        rows = self.rows()
        chosen, error = pick_table('T1', rows)
        self.assertIsNone(chosen)
        self.assertIn('more than one floor', error)
        chosen, error = pick_table('Parcel', rows)
        self.assertIsNone(chosen)
        self.assertIsNone(error)
        chosen, error = pick_table('99999', rows)
        self.assertIsNone(chosen)
        self.assertIsNone(error)


if __name__ == '__main__':
    unittest.main()
