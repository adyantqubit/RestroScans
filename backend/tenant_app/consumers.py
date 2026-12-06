import json
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.conf import settings

from common.tenant_resolution import tenant_slug_from_host
from .services.ws_ticket import decode_ws_ticket


class OrderEventsConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        query = parse_qs(self.scope.get('query_string', b'').decode('utf-8'))
        host = _header(self.scope, 'host')
        slug = tenant_slug_from_host(host, getattr(settings, 'BASE_DOMAIN', 'restroscans.com'))
        ticket = decode_ws_ticket((query.get('ticket') or [''])[0].strip())
        if ticket is None:
            await self.close()
            return
        if slug and slug != ticket.get('tenant'):
            schema = await _schema_for(slug)
            if schema != ticket.get('tenant'):
                await self.close()
                return
        schema = await _schema_for(ticket.get('tenant'))
        if not schema:
            await self.close()
            return
        order_id = ticket.get('order_id') or ''
        if order_id == '__public_catalog__':
            await self.close()
            return
        self.order_id = order_id
        self.group = f'orders_{schema}'
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        group = getattr(self, 'group', None)
        if group:
            await self.channel_layer.group_discard(group, self.channel_name)

    async def order_event(self, event):
        if self.order_id and event.get('order_id') != self.order_id:
            return
        await self.send(text_data=json.dumps(event.get('payload') or {}))


def _header(scope, name):
    target = name.encode('utf-8')
    for key, value in scope.get('headers') or []:
        if key == target:
            return value.decode('utf-8').split(':', 1)[0]
    return ''


@database_sync_to_async
def _schema_for(slug):
    from django.db import connection
    from admin_app.models import Tenant

    connection.set_schema_to_public()
    tenant = Tenant.objects.filter(schema_name=slug).first() or Tenant.objects.filter(tenant_name=slug).first()
    return tenant.schema_name if tenant else None
