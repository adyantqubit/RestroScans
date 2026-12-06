"""Bulk WhatsApp occasions use the platform templates, not a restaurant's Meta account."""

import os
import unittest

import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
django.setup()

from django.test import override_settings  # noqa: E402

from types import SimpleNamespace  # noqa: E402

from tenant_app.services.invoice_share_service import invoice_base_url  # noqa: E402
from tenant_app.services.whatsapp_templates import (  # noqa: E402
    history_line,
    kind_by_id,
    parameter_values,
    public_templates,
)


class Request:
    def __init__(self, host, domain):
        self.tenant = SimpleNamespace(domain_url=domain)
        self.host = host

    def build_absolute_uri(self, path):
        return f'http://{self.host}{path}'


class BroadcastTemplateTests(unittest.TestCase):
    def test_unknown_occasion_is_rejected(self):
        self.assertIsNone(kind_by_id('coupon'))

    def test_blank_offer_is_rejected(self):
        with self.assertRaises(ValueError):
            parameter_values(kind_by_id('offer'), {
                'restaurant_name': 'QA Premium Kitchen',
                'offer_title': '   ',
                'valid_until': '31/12/2026',
            })

    def test_offer_values_follow_the_template_order(self):
        values = parameter_values(kind_by_id('offer'), {
            'restaurant_name': 'QA Premium Kitchen',
            'offer_title': 'Lunch  thali',
            'valid_until': '31/12/2026',
        }, customer_name='Asha')
        self.assertEqual(values, ['Asha', 'QA Premium Kitchen', 'Lunch thali', '31/12/2026'])

    def test_history_line_names_the_occasion(self):
        text = history_line(kind_by_id('festival'), {
            'restaurant_name': 'QA Premium Kitchen',
            'festival_name': 'Diwali',
            'greeting': 'Warm wishes',
        })
        self.assertEqual(text, 'Festival · QA Premium Kitchen · Diwali · Warm wishes')

    @override_settings(
        WHATSAPP_ENABLED=True,
        WHATSAPP_ACCESS_TOKEN='platform-token',
        WHATSAPP_PHONE_NUMBER_ID='12345',
        WHATSAPP_OFFER_TEMPLATE_NAME='offer_note',
        WHATSAPP_FESTIVAL_TEMPLATE_NAME='',
        WHATSAPP_BROADCAST_TEMPLATE_NAME='',
    )
    def test_only_a_named_platform_template_is_ready(self):
        rows = {row['id']: row for row in public_templates()}
        self.assertNotIn('invoice', rows)
        self.assertTrue(rows['offer']['ready'])
        self.assertFalse(rows['festival']['ready'])
        self.assertFalse(rows['update']['ready'])
        self.assertNotIn('template', rows['offer'])
        self.assertNotIn('platform-token', str(rows))


class InvoiceLinkTests(unittest.TestCase):
    def test_paid_invoice_uses_this_restaurant(self):
        request = Request('qa-premium.restroscans.com:8000', 'qa-premium.restroscans.com')
        self.assertEqual(invoice_base_url(request), 'http://qa-premium.restroscans.com:8000')

    def test_paid_invoice_rejects_another_restaurant(self):
        request = Request('qa-limited.restroscans.com', 'qa-premium.restroscans.com')
        self.assertEqual(invoice_base_url(request), '')
