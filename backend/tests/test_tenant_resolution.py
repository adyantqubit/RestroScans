import unittest
from datetime import date
from decimal import Decimal

from common.tenant_resolution import is_local_host, is_private_address, tenant_slug_from_host
from tenant_app.access import requires_staff_token, waiter_may_call
from tenant_app.views.accounts import clean_receipt, is_cash, profit_figures
from tenant_app.views.workforce import SPECIAL_ACCESS_FIELDS, announcement_audiences, can_send_announcement, canonical_staff_role, permissions_for_role


class TenantHostTests(unittest.TestCase):
    def test_subdomain_is_the_tenant(self):
        self.assertEqual(tenant_slug_from_host('tenant1.restroscans.com'), 'tenant1')

    def test_apex_and_www_are_public(self):
        self.assertIsNone(tenant_slug_from_host('restroscans.com'))
        self.assertIsNone(tenant_slug_from_host('www.restroscans.com'))

    def test_local_subdomain(self):
        self.assertEqual(tenant_slug_from_host('tenant1.localhost:8000'), 'tenant1')
        self.assertIsNone(tenant_slug_from_host('localhost:8000'))
        self.assertTrue(is_local_host('127.0.0.1:8000'))
        self.assertTrue(is_private_address('192.168.1.4:8000'))
        self.assertFalse(is_private_address('tenant1.restroscans.com'))

    def test_nested_subdomain_is_not_guessed(self):
        self.assertIsNone(tenant_slug_from_host('a.b.restroscans.com'))


class AccessTests(unittest.TestCase):
    def test_menu_read_is_public_and_menu_write_is_staff(self):
        self.assertFalse(requires_staff_token('GET', '/api/v1/menu-list/'))
        self.assertTrue(requires_staff_token('POST', '/api/v1/menu-list/'))

    def test_customer_order_write_stays_open(self):
        self.assertFalse(requires_staff_token('POST', '/api/v1/customer-details/'))
        self.assertFalse(requires_staff_token('POST', '/api/v1/otp/send/'))

    def test_dashboard_requires_staff(self):
        self.assertTrue(requires_staff_token('GET', '/api/v1/dashboard-data/'))

    def test_preflight_is_open(self):
        self.assertFalse(requires_staff_token('OPTIONS', '/api/v1/dashboard-data/'))

    def test_waiter_token_reaches_staff_work_and_not_owner_reports(self):
        self.assertTrue(waiter_may_call('/api/v1/workforce/staff-operations/'))
        self.assertTrue(waiter_may_call('/api/v1/all-menus/'))
        self.assertTrue(waiter_may_call('/api/v1/expenses/'))
        self.assertTrue(waiter_may_call('/api/v1/revenue-order-report/'))
        self.assertTrue(waiter_may_call('/api/v1/all-customers/'))
        self.assertTrue(waiter_may_call('/api/v1/get_reservations_list/'))
        self.assertTrue(waiter_may_call('/api/v1/reports/analytics/'))
        self.assertFalse(waiter_may_call('/api/v1/menu-details/'))
        self.assertFalse(waiter_may_call('/api/v1/item-details/'))
        self.assertFalse(waiter_may_call('/api/v1/accounts/'))


class StaffRoleTests(unittest.TestCase):
    def test_role_must_be_chosen_from_the_list(self):
        self.assertEqual(canonical_staff_role('waiter'), 'Waiter')
        self.assertEqual(canonical_staff_role('Server'), 'Waiter')
        self.assertEqual(canonical_staff_role('Cook'), 'Chef')
        self.assertEqual(canonical_staff_role('Kitchen'), 'Chef')
        self.assertEqual(canonical_staff_role(' Assistant Manager '), 'Manager')
        self.assertEqual(canonical_staff_role('Supervisor'), 'Manager')
        with self.assertRaises(ValueError):
            canonical_staff_role('water')
        with self.assertRaises(ValueError):
            canonical_staff_role('')

    def test_announcement_group_uses_the_exact_role(self):
        self.assertEqual(announcement_audiences('Waiter', []), ['all', 'waiters'])
        self.assertEqual(announcement_audiences('Chef', []), ['all', 'kitchen'])
        self.assertEqual(announcement_audiences('Supervisor', []), ['all', 'managers'])
        self.assertEqual(announcement_audiences('Cashier', ['kitchen']), ['all', 'kitchen'])
        self.assertEqual(announcement_audiences('water', []), ['all'])

    def test_a_manager_can_send_an_announcement_and_a_waiter_cannot(self):
        self.assertTrue(can_send_announcement('Manager'))
        self.assertTrue(can_send_announcement('Assistant Manager'))
        self.assertTrue(can_send_announcement('Supervisor'))
        self.assertFalse(can_send_announcement('Waiter'))
        self.assertFalse(can_send_announcement('Cashier'))

    def test_a_role_without_boxes_gets_that_jobs_work(self):
        self.assertEqual(
            permissions_for_role('Waiter', None),
            ['orders', 'order_history', 'tables', 'billing', 'customers'],
        )
        self.assertEqual(permissions_for_role('Chef', []), [])
        self.assertIn('kitchen', permissions_for_role('Manager', None))

    def test_special_access_switches_are_separate_from_the_role(self):
        self.assertEqual(
            SPECIAL_ACCESS_FIELDS,
            (
                'can_approve',
                'can_edit_expenses',
                'can_send_announcements',
                'can_verify_payments',
                'can_adjust_complaints',
                'can_issue_cash',
                'can_correct_attendance',
            ),
        )


class AccountModeTests(unittest.TestCase):
    def test_cash_is_separate_from_bank_and_upi(self):
        self.assertTrue(is_cash('Cash'))
        self.assertTrue(is_cash(''))
        self.assertFalse(is_cash('UPI'))
        self.assertFalse(is_cash('Bank Transfer'))

    def test_other_money_in_raises_profit_and_costs_lower_it(self):
        books = profit_figures(1000, 200, 50, 300, 100, 150)
        self.assertEqual(books['sales'], Decimal('1200.00'))
        self.assertEqual(books['order_sales'], Decimal('1000.00'))
        self.assertEqual(books['other_receipts'], Decimal('200.00'))
        self.assertEqual(books['net_sales'], Decimal('1150.00'))
        self.assertEqual(books['gross_profit'], Decimal('850.00'))
        self.assertEqual(books['profit'], Decimal('600.00'))

    def test_a_receipt_names_where_the_money_came_from(self):
        today = date(2026, 12, 4)
        with self.assertRaises(ValueError):
            clean_receipt({
                'date': '2026-12-01', 'source': '  ', 'particular': 'Advance',
                'amount': '100', 'payment_mode': 'Cash',
            }, today)
        with self.assertRaises(ValueError):
            clean_receipt({
                'date': '2026-12-05', 'source': 'Reservation', 'particular': 'Advance',
                'amount': '100', 'payment_mode': 'Cash',
            }, today)
        row = clean_receipt({
            'date': '2026-12-01', 'source': 'Reservation', 'particular': 'Table for Saturday',
            'amount': '500', 'payment_mode': 'UPI', 'reference': 'UPI123',
        }, today)
        self.assertEqual(row['source'], 'Reservation')
        self.assertEqual(row['amount'], Decimal('500.00'))
        self.assertFalse(is_cash(row['payment_mode']))


if __name__ == '__main__':
    unittest.main()
