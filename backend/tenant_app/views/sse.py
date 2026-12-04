"""Authenticated, tenant-isolated SSE stream. Run under an ASGI server."""
import json
import time
from django.conf import settings
from django.http import HttpResponse, StreamingHttpResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET
from ..services.sse_bus import redis_client, channel_for
from ..services.ws_ticket import read_ws_ticket

@never_cache
@require_GET
def order_event_stream(request, tenant=None):
    schema = getattr(request.tenant, 'schema_name', '')
    ticket = request.GET.get('ticket', '')
    order_id = read_ws_ticket(ticket, schema)
    if order_id is None or not schema or schema == 'public':
        return HttpResponse('Unauthorized', status=401)
    if not getattr(settings, 'REDIS_URL', ''):
        return HttpResponse('SSE requires REDIS_URL', status=503)
    try:
        client = redis_client()
        client.ping()
    except Exception:
        return HttpResponse('SSE transport unavailable', status=503)

    def stream():
        pubsub = client.pubsub(ignore_subscribe_messages=True)
        started = time.monotonic()
        try:
            pubsub.subscribe(channel_for(schema))
            yield 'retry: 3000\n\n'
            while time.monotonic() - started < 240:
                message = pubsub.get_message(timeout=15)
                if not message:
                    yield ': heartbeat\n\n'
                    continue
                if message.get('type') != 'message':
                    continue
                try:
                    payload = json.loads(message['data'])
                except (ValueError, TypeError):
                    continue
                if payload.get('event_type') in ('KitchenAvailabilityChanged', 'CatalogChanged'):
                    yield 'event: catalog-availability\ndata: {}\n\n'.format(json.dumps(payload))
                    continue
                if order_id == '__public_catalog__':
                    continue
                if order_id and str(payload.get('order_id')) != str(order_id):
                    continue
                if payload.get('event_type') == 'StaffAnnouncementChanged':
                    if not order_id:
                        yield 'event: staff-announcement-change\ndata: {}\n\n'
                    continue
                event_id = payload.get('event_id')
                if event_id:
                    yield 'id: {}\n'.format(event_id)
                yield 'event: order-change\ndata: {}\n\n'.format(json.dumps(payload))
        finally:
            pubsub.close()
            client.close()

    response = StreamingHttpResponse(stream(), content_type='text/event-stream; charset=utf-8')
    response['Cache-Control'] = 'no-cache, no-transform'
    response['X-Accel-Buffering'] = 'no'
    return response
