import logging
from django.db import connection, transaction
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import serializers
from admin_app.authentication import ROLE_OWNER
from ..models import StaffAnnouncement
from ..services.sse_bus import publish_tenant_event
from ..services.ws_ticket import issue_ws_ticket
from .workforce import logged_employee, staff_permissions

logger = logging.getLogger(__name__)
AUDIENCES = ('all', 'waiters', 'kitchen', 'managers')

class AnnouncementSerializer(serializers.ModelSerializer):
    recipients = serializers.ChoiceField(choices=AUDIENCES)
    priority = serializers.ChoiceField(choices=('normal', 'urgent'))
    title = serializers.CharField(max_length=150)
    message = serializers.CharField(max_length=2000)

    class Meta:
        model = StaffAnnouncement
        fields = ('id', 'title', 'message', 'recipients', 'priority', 'sender', 'created_at', 'updated_at')
        read_only_fields = ('id', 'sender', 'created_at', 'updated_at')


def access(request):
    identity = getattr(request, 'staff', None)
    if not identity or connection.schema_name == 'public':
        return None, False, []
    if identity.role == ROLE_OWNER:
        return 'Restaurant Admin', True, list(AUDIENCES)
    employee = logged_employee(request)
    if not employee:
        return None, False, []
    permissions = staff_permissions(employee, request)
    role = employee.role.lower()
    audiences = ['all']
    if 'waiter' in role or 'server' in role:
        audiences.append('waiters')
    if 'kitchen' in role or 'chef' in role or 'cook' in role or 'kitchen' in permissions:
        audiences.append('kitchen')
    if 'manager' in role:
        audiences.append('managers')
    return employee.name, False, audiences


def invalidate():
    schema = connection.schema_name
    def publish():
        try:
            # No message content on the shared stream; recipients are checked by GET.
            publish_tenant_event(schema, 'StaffAnnouncementChanged')
        except Exception:
            logger.exception('Announcement SSE publish failed')
    transaction.on_commit(publish)


class StaffAnnouncementAPI(APIView):
    def get(self, request, tenant=None, pk=None):
        sender, can_manage, audiences = access(request)
        if sender is None:
            return Response({'error': 'Staff access required.'}, status=403)
        if pk is not None:
            return Response({'error': 'Use the announcement list.'}, status=405)
        qs = StaffAnnouncement.objects.order_by('-updated_at', '-id')
        return Response({'results': AnnouncementSerializer(qs.filter(recipients__in=audiences), many=True).data,
                         'can_manage': can_manage,
                         'history': AnnouncementSerializer(qs, many=True).data if can_manage and request.query_params.get('manage') == '1' else []})

    def post(self, request, tenant=None, pk=None):
        sender, can_manage, _ = access(request)
        if not can_manage:
            return Response({'error': 'Restaurant Admin access required.'}, status=403)
        if pk is not None:
            return Response({'error': 'Use the announcement list.'}, status=405)
        serializer = AnnouncementSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            serializer.save(sender=sender)
            invalidate()
        return Response(serializer.data, status=201)

    def patch(self, request, pk=None, tenant=None):
        sender, can_manage, _ = access(request)
        if not can_manage:
            return Response({'error': 'Restaurant Admin access required.'}, status=403)
        with transaction.atomic():
            obj = StaffAnnouncement.objects.select_for_update().filter(pk=pk).first()
            if obj is None:
                return Response({'error': 'Announcement not found.'}, status=404)
            serializer = AnnouncementSerializer(obj, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            serializer.save()
            invalidate()
        return Response(serializer.data)

    def delete(self, request, pk=None, tenant=None):
        _, can_manage, _ = access(request)
        if not can_manage:
            return Response({'error': 'Restaurant Admin access required.'}, status=403)
        with transaction.atomic():
            deleted, _ = StaffAnnouncement.objects.filter(pk=pk).delete()
            if not deleted:
                return Response({'error': 'Announcement not found.'}, status=404)
            invalidate()
        return Response(status=204)


class StaffLiveTicketAPI(APIView):
    def post(self, request, tenant=None):
        if not getattr(request, 'staff', None) or connection.schema_name == 'public':
            return Response({'error': 'Staff access required.'}, status=403)
        return Response({'data': {'ticket': issue_ws_ticket(connection.schema_name)}})
