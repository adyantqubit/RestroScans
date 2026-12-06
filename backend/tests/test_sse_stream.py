"""SSE framing and ticket scope, without Redis."""

import os
import unittest
from contextlib import contextmanager
from types import SimpleNamespace
from unittest import mock

import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
django.setup()

from tenant_app.services.sse_stream import (  # noqa: E402
    format_sse,
    local_bus,
    origin_allowed,
    resolve_stream_schema,
)
from tenant_app.services.ws_ticket import decode_ws_ticket, issue_ws_ticket  # noqa: E402


class SseFrameTests(unittest.TestCase):
    def test_staff_stream_names_live_events(self):
        announcement = format_sse({'event_type': 'StaffAnnouncementChanged'}, '')
        self.assertIn('event: staff-announcement-change\n', announcement)
        self.assertIn('"event_type":"StaffAnnouncementChanged"', announcement)

        reservation = format_sse({'event_type': 'ReservationChanged', 'reservation_id': 4}, '')
        self.assertIn('event: reservation-change\n', reservation)

        table = format_sse({'event_type': 'TableStatusChanged', 'table_id': 2, 'status': 'occupied'}, '')
        self.assertIn('event: table-change\n', table)

        cash = format_sse({'event_type': 'CashHandoverChanged', 'action': 'expense'}, '')
        self.assertIn('event: cash-handover-change\n', cash)

        order = format_sse({'event_type': 'OrderCreated', 'order_id': 'A1', 'event_id': 9}, '')
        self.assertIn('event: order-change\n', order)
        self.assertIn('id: 9\n', order)

    def test_customer_ticket_does_not_see_other_orders_or_announcements(self):
        self.assertIsNone(format_sse({'event_type': 'OrderCreated', 'order_id': 'B2'}, 'A1'))
        self.assertIsNone(format_sse({'event_type': 'StaffAnnouncementChanged'}, 'A1'))
        self.assertIsNone(format_sse({'event_type': 'ReservationChanged'}, 'A1'))
        own = format_sse({'event_type': 'OrderStatusChanged', 'order_id': 'A1'}, 'A1')
        self.assertIn('event: order-change\n', own)
        menu = format_sse({'event_type': 'KitchenAvailabilityChanged', 'item_id': 1}, 'A1')
        self.assertIn('event: catalog-availability\n', menu)

    def test_catalog_ticket_is_menu_only(self):
        self.assertIsNone(format_sse({'event_type': 'OrderCreated', 'order_id': 'A1'}, '__public_catalog__'))
        self.assertIn(
            'event: catalog-availability\n',
            format_sse({'event_type': 'CatalogChanged'}, '__public_catalog__'),
        )


class SseRouteTests(unittest.TestCase):
    def test_loopback_and_matching_host_use_the_ticket(self):
        self.assertEqual(resolve_stream_schema('127.0.0.1', 'cafe', 'restroscans.com'), 'cafe')
        self.assertEqual(resolve_stream_schema('cafe.restroscans.com:8000', 'cafe', 'restroscans.com'), 'cafe')
        self.assertIsNone(resolve_stream_schema('cafe.restroscans.com', '', 'restroscans.com'))
        self.assertIsNone(resolve_stream_schema('cafe.restroscans.com', 'public', 'restroscans.com'))

    def test_a_different_restaurant_host_is_rejected(self):
        @contextmanager
        def public_schema(_name):
            yield

        tenant = SimpleNamespace(schema_name='other')
        with mock.patch('tenant_schemas.utils.schema_context', public_schema), \
                mock.patch('admin_app.models.Tenant') as model:
            model.objects.filter.return_value.first.return_value = tenant
            self.assertIsNone(resolve_stream_schema('other.restroscans.com', 'cafe', 'restroscans.com'))

    def test_tenant_name_host_matches_the_schema_on_the_ticket(self):
        @contextmanager
        def public_schema(_name):
            yield

        tenant = SimpleNamespace(schema_name='cafe')
        with mock.patch('tenant_schemas.utils.schema_context', public_schema), \
                mock.patch('admin_app.models.Tenant') as model:
            model.objects.filter.return_value.first.side_effect = [None, tenant]
            self.assertEqual(resolve_stream_schema('demo.restroscans.com', 'cafe', 'restroscans.com'), 'cafe')

    def test_local_origins_can_listen_on_another_port(self):
        self.assertTrue(origin_allowed('http://localhost:3001', '127.0.0.1'))
        self.assertTrue(origin_allowed('http://cafe.restroscans.com:3000', 'cafe.restroscans.com'))
        self.assertFalse(origin_allowed('http://evil.example', 'cafe.restroscans.com'))

    def test_ticket_round_trip_keeps_staff_and_order_scope(self):
        staff = decode_ws_ticket(issue_ws_ticket('cafe'))
        self.assertEqual(staff['tenant'], 'cafe')
        self.assertEqual(staff['order_id'], '')
        customer = decode_ws_ticket(issue_ws_ticket('cafe', 'A1'))
        self.assertEqual(customer['order_id'], 'A1')
        self.assertIsNone(decode_ws_ticket('not-a-ticket'))

    def test_local_bus_delivers_one_restaurant_only(self):
        inbox = local_bus.subscribe('sse-test-cafe')
        other = local_bus.subscribe('sse-test-other')
        try:
            local_bus.publish('sse-test-cafe', {'event_type': 'OrderCreated', 'order_id': 'A1'})
            self.assertEqual(inbox.get_nowait()['order_id'], 'A1')
            self.assertTrue(other.empty())
        finally:
            local_bus.unsubscribe('sse-test-cafe', inbox)
            local_bus.unsubscribe('sse-test-other', other)
