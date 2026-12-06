"""A new menu, category, or dish cannot be saved without a name."""

import os
import unittest

import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
django.setup()

from tenant_app.views.catalog import _name_required  # noqa: E402


class Request:
    def __init__(self, data):
        self.data = data


class CatalogNameTests(unittest.TestCase):
    def test_blank_create_is_rejected(self):
        response = _name_required(Request({}))
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['error'], 'Enter a name.')

    def test_named_create_continues(self):
        self.assertIsNone(_name_required(Request({'name': 'Lunch'})))

    def test_update_may_omit_the_name(self):
        self.assertIsNone(_name_required(Request({'id': 1})))
