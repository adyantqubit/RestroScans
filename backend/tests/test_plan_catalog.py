"""Plan codes and API gates, without a database."""

import json
import os
import unittest
from types import SimpleNamespace
from unittest import mock

import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
django.setup()

from admin_app.plan_catalog import (  # noqa: E402
    STARTER,
    codes_for_tenant,
    combine_features,
    extras_to_store,
    feature_code,
    missing_requirements,
    order_write_data,
    plan_denied,
    plan_name_of,
    subscription_ended,
    required_feature,
)


def restaurant(plan=''):
    return SimpleNamespace(
        path_info='',
        tenant=SimpleNamespace(schema_name='cafe', Subscribe_plan=plan),
    )


class PlanCatalogTests(unittest.TestCase):
    def test_labels_and_legacy_names_map_to_codes(self):
        self.assertEqual(feature_code('order cancel'), 'order_cancel')
        self.assertEqual(feature_code('menu view'), 'menu')
        self.assertEqual(feature_code('loyality point'), 'loyalty')
        self.assertEqual(feature_code('order'), 'order')

    def test_ordering_api_is_refused_on_the_starter_plan(self):
        request = restaurant()
        request.path_info = '/api/v1/customer-details/'
        self.assertEqual(required_feature(request.path_info), 'order')
        denied = plan_denied(request)
        self.assertIsNotNone(denied)
        self.assertEqual(denied.status_code, 403)

    def test_menu_api_stays_open_on_the_starter_plan(self):
        request = restaurant()
        request.path_info = '/api/v1/menu-list/'
        self.assertEqual(required_feature(request.path_info), '')
        self.assertIsNone(plan_denied(request))

    def test_starter_includes_offer_banners_and_a_plan_without_them_is_blocked(self):
        self.assertIn('offer', STARTER)
        self.assertNotIn('discount', STARTER)
        request = restaurant()
        request.path_info = '/api/v1/offer-details/'
        self.assertEqual(required_feature(request.path_info, 'GET'), '')
        self.assertEqual(required_feature(request.path_info, 'POST'), 'offer')

        request.method = 'POST'
        with mock.patch('admin_app.plan_catalog.codes_for_request', return_value=list(STARTER)):
            self.assertIsNone(plan_denied(request))

        without_offer = [code for code in STARTER if code != 'offer']
        request.method = 'GET'
        with mock.patch('admin_app.plan_catalog.codes_for_request', return_value=without_offer):
            empty = plan_denied(request)
        self.assertEqual(empty.status_code, 200)
        body = json.loads(empty.content)
        self.assertEqual(body['offerBanner'], [])
        self.assertEqual(body['offerItemList'], [])

        request.method = 'POST'
        with mock.patch('admin_app.plan_catalog.codes_for_request', return_value=without_offer):
            denied = plan_denied(request)
        self.assertEqual(denied.status_code, 403)

    def test_login_lockout_counts_failures_for_one_account(self):
        from common.login_guard import clear_failures, record_failure, too_many_attempts

        bucket = 'test-owner:127.0.0.1:audit@example.com'
        clear_failures(bucket)
        self.assertFalse(too_many_attempts(bucket))
        for _ in range(8):
            record_failure(bucket)
        self.assertTrue(too_many_attempts(bucket))
        clear_failures(bucket)
        self.assertFalse(too_many_attempts(bucket))

    def test_public_site_is_not_gated(self):
        request = SimpleNamespace(path_info='/api/v1/customer-details/', tenant=SimpleNamespace(schema_name='public'))
        self.assertIsNone(plan_denied(request))

    def test_starter_cannot_cancel_or_keep_a_discount_on_an_order_save(self):
        request = restaurant()
        _data, denied = order_write_data(request, {'order_status': 'Cancelled', 'discount_rupees': '10'})
        self.assertEqual(denied.status_code, 403)

        data, denied = order_write_data(request, {'order_status': 'Confirm', 'discount_rupees': '10'})
        self.assertIsNone(denied)
        self.assertNotIn('discount_rupees', data)

    def test_no_plan_is_the_starter_set(self):
        self.assertIn('menu', STARTER)
        self.assertIn('offer', STARTER)
        self.assertNotIn('order', STARTER)


class SubscriptionTests(unittest.TestCase):
    def test_active_without_an_end_date_stays_open(self):
        tenant = SimpleNamespace(schema_name='cafe', subscription_status='active', subscription_ends_on=None)
        self.assertFalse(subscription_ended(tenant))

    def test_expired_status_and_a_past_date_both_block(self):
        from datetime import date
        expired = SimpleNamespace(schema_name='cafe', subscription_status='expired', subscription_ends_on=None)
        lapsed = SimpleNamespace(schema_name='cafe', subscription_status='trial', subscription_ends_on=date(2020, 1, 1))
        self.assertTrue(subscription_ended(expired))
        self.assertTrue(subscription_ended(lapsed))
        request = restaurant('delicious')
        request.tenant.subscription_status = 'expired'
        request.tenant.subscription_ends_on = None
        request.path_info = '/api/v1/all-orders/'
        request.method = 'GET'
        denied = plan_denied(request)
        self.assertEqual(denied.status_code, 403)


class ChoiceFieldTests(unittest.TestCase):
    def test_misspelled_plan_or_feature_is_rejected(self):
        from django.core.exceptions import ValidationError
        from admin_app.models import PlanFeature, Tenant, TenantExtraFeature
        with self.assertRaises(ValidationError):
            Tenant._meta.get_field('Subscribe_plan').clean('yammy', None)
        Tenant._meta.get_field('Subscribe_plan').clean('yummy', None)
        with self.assertRaises(ValidationError):
            PlanFeature(plan='yammy', feature='menu').full_clean(validate_unique=False)
        PlanFeature(plan='yummy', feature='order').full_clean(validate_unique=False)
        with self.assertRaises(ValidationError):
            TenantExtraFeature(feature='reservations').full_clean(exclude=['tenant'], validate_unique=False)

    def test_a_feature_cannot_be_saved_without_the_one_it_needs(self):
        self.assertTrue(missing_requirements(['discount']))
        self.assertEqual(missing_requirements(['order', 'discount', 'payment']), [])

    def test_a_blank_plan_is_reported_as_starter(self):
        from admin_app.plan_catalog import codes_for_plan

        restaurant = SimpleNamespace(Subscribe_plan='', pk=None)
        self.assertEqual(plan_name_of(restaurant), 'starter')
        self.assertEqual(codes_for_tenant(restaurant), codes_for_plan(''))

    def test_an_extra_feature_stays_on_the_restaurant_it_was_added_to(self):
        defaults = ['menu', 'admin', 'order']
        first = combine_features(defaults, [])
        second = combine_features(defaults, ['staff'])
        self.assertNotIn('staff', first)
        self.assertIn('staff', second)
        self.assertNotIn('staff', defaults)

    def test_a_feature_the_plan_already_has_is_not_stored_as_an_extra(self):
        self.assertEqual(extras_to_store(['menu', 'order'], ['order', 'staff']), ['staff'])

if __name__ == '__main__':
    unittest.main()
