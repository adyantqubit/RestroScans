"""Public signed invoice view: no session needed; tenant and expiry verified."""
from django.core import signing
from django.http import Http404
from django.views.decorators.http import require_GET
from tenant_app.models import Order
from tenant_app.services.invoice_share_service import resolve_invoice_token
from tenant_app.views.reports import _receipt_context
from common.printable import RECEIPT_PAGE, printable_response


@require_GET
def shared_invoice(request, token):
    try:
        order = resolve_invoice_token(token)
    except (signing.BadSignature, signing.SignatureExpired, Order.DoesNotExist, ValueError, TypeError):
        raise Http404('Invoice link is invalid or expired')
    context = _receipt_context(request, order.pk)
    response = printable_response(request, 'admin/receipt.html', context, RECEIPT_PAGE)
    response['Referrer-Policy'] = 'no-referrer'
    response['X-Robots-Tag'] = 'noindex, nofollow'
    return response
