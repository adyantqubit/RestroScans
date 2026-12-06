from django.db import connection
from rest_framework.views import APIView

from admin_app.authentication import staff_identity_for_tenant
from admin_app.middlewares import bearer_token
from common.responses import api_response
from ..models import Order, OrderEvent
from ..order_access import ensure_order_access
from ..services.ws_ticket import issue_ws_ticket


class OrderEventsAPI(APIView):
    """Changes since `after` for one order, or for the whole restaurant when staff is signed in."""

    def get(self, request, tenant):
        current = getattr(request, 'tenant', None)
        if connection.needs_rollback:
            connection.rollback()
        if current is not None and getattr(current, 'schema_name', '') not in ('', 'public'):
            connection.set_tenant(current)
        try:
            after = int(request.GET.get('after') or 0)
        except (TypeError, ValueError):
            after = 0
        order_id = (request.GET.get('order_id') or '').strip()
        recent = request.GET.get('recent') in ('1', 'true')
        queryset = OrderEvent.objects.select_related('order').filter(id__gt=after).order_by('-id' if recent else 'id')
        if order_id:
            order = Order.objects.select_related('customer_id').filter(order_id=order_id).first()
            if order is not None:
                ensure_order_access(request, tenant, order)
            queryset = queryset.filter(order__order_id=order_id)
        elif staff_identity_for_tenant(bearer_token(request), request.tenant.schema_name) is None:
            return api_response(False, 'Sign in required.', status_code=401)

        events = []
        for event in queryset[:40 if recent else 100]:
            events.append({
                'id': event.id,
                'event_type': event.event_type,
                'order_pk': event.order_id,
                'order_id': event.order.order_id,
                'order_status': event.order_status,
                'payment_status': event.payment_status,
                'actor': event.actor,
                'summary': event.summary,
                'created_at': event.created_at.isoformat() if event.created_at else '',
            })
        return api_response(True, '', {'events': events})


class WsTicketAPI(APIView):
    """Hand out a one-minute ticket for ``/ws/orders/``.

    Staff get a restaurant-wide ticket. A customer sends ``order_id`` and gets a ticket for that order
    only, if they own it (see ``order_access``).
    """

    def post(self, request, tenant):
        order_id = str(request.data.get('order_id') or '').strip()
        if request.data.get('catalog_only') is True:
            return api_response(True, '', {'ticket': issue_ws_ticket(request.tenant.schema_name, '__public_catalog__')})
        if order_id == '__public_catalog__':
            return api_response(False, 'Invalid order.', status_code=400)
        if order_id:
            order = Order.objects.select_related('customer_id').filter(order_id=order_id).first()
            if order is None:
                return api_response(False, 'Order not found.', status_code=404)
            ensure_order_access(request, tenant, order)
        elif staff_identity_for_tenant(bearer_token(request), request.tenant.schema_name) is None:
            return api_response(False, 'Sign in required.', status_code=401)
        return api_response(True, '', {'ticket': issue_ws_ticket(request.tenant.schema_name, order_id)})
