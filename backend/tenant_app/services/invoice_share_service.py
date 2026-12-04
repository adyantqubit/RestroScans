"""Tenant-scoped, expiring customer invoice links and payment notification hook."""
import logging
from urllib.parse import urljoin
from django.conf import settings
from django.core import signing
from django.db import connection, transaction
from tenant_app.models import Order
from tenant_app.services.whatsapp_service import send_invoice_ready

logger = logging.getLogger('custom_logger')
SALT = 'restroscans.invoice-share.v1'


def invoice_token(order_pk, schema):
    return signing.dumps({'order': order_pk, 'tenant': schema}, salt=SALT, compress=True)


def resolve_invoice_token(token):
    data = signing.loads(token, salt=SALT, max_age=getattr(settings, 'INVOICE_LINK_MAX_AGE_SECONDS', 604800))
    if data.get('tenant') != connection.schema_name:
        raise signing.BadSignature('Wrong tenant')
    return Order.objects.select_related('customer_id').get(pk=data['order'], payment_status__in=('Paid', 'Completed'))


def schedule_paid_invoice_notification(request, order_pk):
    """Call inside the successful payment transaction, exactly once per transition."""
    schema = connection.schema_name
    base = (getattr(settings, 'PUBLIC_INVOICE_BASE_URL', '') or '').strip().rstrip('/')
    if not base:
        base = request.build_absolute_uri('/').rstrip('/')
    # In production PUBLIC_INVOICE_BASE_URL must be a tenant-specific public API origin.
    # Never substitute a different tenant's host.
    from urllib.parse import urlsplit
    host = urlsplit(base).hostname or ''
    if host not in ('localhost', '127.0.0.1') and not (host == schema + '.' + settings.BASE_DOMAIN):
        logger.warning('Invoice WhatsApp skipped: public invoice base URL is not tenant-specific')
        return
    link = f'{base}/api/v1/invoice/share/{invoice_token(order_pk, schema)}/'

    def send_after_commit():
        try:
            # Transaction callbacks execute with the same tenant connection context.
            order = Order.objects.select_related('customer_id').get(pk=order_pk)
            if order.payment_status not in ('Paid', 'Completed'):
                return
            restaurant = getattr(request.tenant, 'restaurant_name', None)
            send_invoice_ready(
                phone=order.customer_id.contact_number,
                customer_name=order.customer_name or order.customer_id.name or 'Customer',
                restaurant_name=getattr(restaurant, 'restaurant_name', '') or 'Restaurant',
                invoice_url=link,
                order_number=order.order_id,
            )
        except Exception:
            logger.exception('Invoice WhatsApp notification could not be dispatched')
    transaction.on_commit(send_after_commit)
