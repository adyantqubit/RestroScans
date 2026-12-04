from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.views import APIView
from rest_framework.response import Response
from ..models import Order, OrderItem
from ..order_access import ensure_order_access
from ..services.notification_service import _save_event, _publish_after_commit


class ItemComplaintAPI(APIView):
    def post(self, request, tenant):
        text = request.data.get('complaint')
        if not isinstance(text, str) or not text.strip() or len(text.strip()) > 500:
            return Response({'message': 'Enter a complaint of 1 to 500 characters.'}, status=400)
        item_id = request.data.get("item_id")
        if not str(item_id).isdigit():
            return Response({"message": "Invalid order item."}, status=400)
        with transaction.atomic():
            order = get_object_or_404(Order.objects.select_for_update(), order_id=request.data.get('order_id'))
            ensure_order_access(request, tenant, order)
            line = get_object_or_404(OrderItem.objects.select_for_update(), pk=item_id, order_id=order)
            if order.order_status != 'Served' or line.item_status != 'Confirm':
                return Response({'message': 'Complaints are available only for served items.'}, status=409)
            if line.customer_complaint:
                return Response({'message': 'Complaint already submitted for this item.'}, status=409)
            now = timezone.now()
            # Update only complaint columns; do not invoke pricing/status save hooks.
            OrderItem.objects.filter(pk=line.pk).update(customer_complaint=text.strip(), complaint_created_at=now)
            summary = f'Customer complaint on order {order.order_id}, item {line.item}'
            event = _save_event(order, 'OrderModified', summary)
            _publish_after_commit(order, 'OrderModified', summary, event)
        return Response({'customer_complaint': text.strip(), 'complaint_created_at': now}, status=201)
