"""Owner WhatsApp message to this restaurant's customer phone numbers.

Sends use the RestroScans Meta account and its approved templates.
"""

from rest_framework.response import Response
from rest_framework.views import APIView

from tenant_app.models import CustomerBroadcast, CustomerDetail
from tenant_app.services.otp_service import _clean_phone
from tenant_app.services.whatsapp_service import send_template
from tenant_app.services.whatsapp_templates import (
    account_ready,
    history_line,
    kind_by_id,
    parameter_values,
    public_templates,
    template_language,
    template_name,
)
from tenant_app.views.workforce import owner

SEND_LIMIT = 500
NOT_CONNECTED = 'WhatsApp broadcast is not configured for this server.'


def _restaurant_name(request):
    linked = getattr(getattr(request, 'tenant', None), 'restaurant_name', None)
    name = getattr(linked, 'restaurant_name', '') or ''
    return ' '.join(str(name).split())


def _recipients():
    seen = []
    known = set()
    for customer in CustomerDetail.objects.all().only('contact_number', 'name', 'last_customer_name'):
        phone = _clean_phone(customer.contact_number)
        if not phone or phone in known:
            continue
        known.add(phone)
        name = ' '.join(str(customer.last_customer_name or customer.name or 'Guest').split()) or 'Guest'
        seen.append((phone, name[:80]))
    return seen


class CustomerBroadcastAPI(APIView):
    def get(self, request):
        if not owner(request):
            return Response({'error': 'Owner access required'}, status=403)
        rows = CustomerBroadcast.objects.all()[:20]
        phones = _recipients()
        templates = public_templates()
        return Response({
            'ready': any(item['ready'] for item in templates),
            'account_ready': account_ready(),
            'restaurant_name': _restaurant_name(request),
            'recipient_count': len(phones),
            'recipients': [{'name': name, 'phone': phone} for phone, name in phones],
            'templates': templates,
            'results': [{
                'id': row.id,
                'message': row.message,
                'channel': row.channel,
                'recipient_count': row.recipient_count,
                'sent_count': row.sent_count,
                'failed_count': row.failed_count,
                'created_at': row.created_at.isoformat(),
            } for row in rows],
        })

    def post(self, request):
        if not owner(request):
            return Response({'error': 'Owner access required'}, status=403)
        kind_id = str(request.data.get('kind') or '').strip().lower()
        slots = request.data.get('slots')
        if not kind_id and request.data.get('message'):
            kind_id = 'update'
            slots = {'message': request.data.get('message')}
        kind = kind_by_id(kind_id)
        if kind is None:
            return Response({'error': 'Choose offer, festival, or update.'}, status=400)
        if not template_name(kind):
            return Response({'error': NOT_CONNECTED}, status=409)
        try:
            sample = parameter_values(kind, slots or {}, customer_name='Guest')
        except ValueError as exc:
            return Response({'error': str(exc)}, status=400)
        if not sample:
            return Response({'error': 'Enter the message details.'}, status=400)
        phones = _recipients()
        if not phones:
            return Response({'error': 'No customer phone numbers to message.'}, status=400)
        if len(phones) > SEND_LIMIT:
            return Response({'error': f'A send is limited to {SEND_LIMIT} customers. This list has {len(phones)}.'}, status=400)
        sent = 0
        failed = 0
        name_index = next((index for index, slot in enumerate(kind['slots']) if slot.get('automatic')), None)
        template = template_name(kind)
        language = template_language(kind)
        for phone, customer_name in phones:
            values = list(sample)
            if name_index is not None:
                values[name_index] = customer_name
            try:
                ok = send_template(phone=phone, template_name=template, language=language, values=values)
            except Exception:
                ok = False
            if ok:
                sent += 1
            else:
                failed += 1
        row = CustomerBroadcast.objects.create(
            message=history_line(kind, slots or {}),
            channel='whatsapp',
            recipient_count=len(phones),
            sent_count=sent,
            failed_count=failed,
        )
        return Response({
            'id': row.id,
            'kind': kind['id'],
            'sent_count': sent,
            'failed_count': failed,
            'recipient_count': len(phones),
        }, status=201)
