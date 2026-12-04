"""Non-blocking ASGI SSE endpoint; JWT is tenant/order scoped and short lived."""
import asyncio
import json
from urllib.parse import parse_qs
from django.conf import settings
from tenant_app.services.ws_ticket import read_ws_ticket
from tenant_app.services.sse_bus import channel_for

async def send_response(send, status, body, headers=None):
    await send({'type': 'http.response.start', 'status': status, 'headers': headers or [(b'content-type', b'text/plain; charset=utf-8')]})
    await send({'type': 'http.response.body', 'body': body, 'more_body': False})

async def order_sse_asgi(scope, receive, send):
    headers = dict(scope.get('headers') or [])
    host = headers.get(b'host', b'').decode('latin1').split(':')[0].lower()
    origin = headers.get(b'origin', b'').decode('latin1')
    # Host must be a restaurant subdomain; never trust an arbitrary tenant query param.
    base = str(getattr(settings, 'BASE_DOMAIN', 'restroscans.com')).strip('.').lower()
    if not host.endswith('.' + base):
        await send_response(send, 403, b'Invalid restaurant host')
        return
    schema = host[:-(len(base) + 1)]
    if not schema or '.' in schema or schema == 'public':
        await send_response(send, 403, b'Invalid tenant')
        return
    query = parse_qs(scope.get('query_string', b'').decode('utf-8', 'replace'))
    ticket = query.get('ticket', [''])[0]
    order_id = read_ws_ticket(ticket, schema)
    if order_id is None:
        await send_response(send, 401, b'Invalid or expired SSE ticket')
        return
    if not getattr(settings, 'REDIS_URL', ''):
        await send_response(send, 503, b'REDIS_URL not configured')
        return
    # Only allow same-host origins (frontend may run on a different port).
    cors = []
    if origin:
        from urllib.parse import urlsplit
        try:
            parsed = urlsplit(origin)
            if parsed.hostname != host or parsed.scheme not in ('http', 'https'):
                await send_response(send, 403, b'Invalid origin')
                return
            cors = [(b'access-control-allow-origin', origin.encode('latin1')), (b'vary', b'Origin')]
        except ValueError:
            await send_response(send, 403, b'Invalid origin')
            return
    try:
        import redis.asyncio as aioredis
        client = aioredis.from_url(settings.REDIS_URL, socket_connect_timeout=3, socket_timeout=20)
        await client.ping()
        pubsub = client.pubsub(ignore_subscribe_messages=True)
        await pubsub.subscribe(channel_for(schema))
    except Exception:
        await send_response(send, 503, b'Redis unavailable')
        return
    try:
        await send({'type': 'http.response.start', 'status': 200, 'headers': [(b'content-type', b'text/event-stream; charset=utf-8'), (b'cache-control', b'no-cache, no-transform'), (b'x-accel-buffering', b'no'), *cors]})
        await send({'type': 'http.response.body', 'body': b': connected\nretry: 5000\n\n', 'more_body': True})
        loop = asyncio.get_running_loop()
        end = loop.time() + 210
        while loop.time() < end:
            try:
                message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=10)
            except (asyncio.CancelledError, ConnectionError):
                break
            if message and message.get('type') == 'message':
                try:
                    payload = json.loads(message['data'])
                except (ValueError, TypeError):
                    continue
                # Order-scoped customer tickets may receive public item availability,
                # but must never receive reservations, table operations, or other orders.
                if order_id == '__public_catalog__' and payload.get('event_type') not in ('KitchenAvailabilityChanged', 'CatalogChanged'):
                    continue
                if order_id and payload.get('event_type') not in ('KitchenAvailabilityChanged', 'CatalogChanged') and str(payload.get('order_id')) != str(order_id):
                    continue
                if order_id and payload.get('event_type') == 'StaffAnnouncementChanged':
                    continue
                data = json.dumps(payload, separators=(',', ':')).encode('utf8')
                event_name = {
                    'KitchenAvailabilityChanged': b'catalog-availability',
                    'CatalogChanged': b'catalog-availability',
                    'ReservationChanged': b'reservation-change',
                    'TableStatusChanged': b'table-change',
                    'CashHandoverChanged': b'cash-handover-change',
                    'StaffAnnouncementChanged': b'staff-announcement-change',
                }.get(payload.get('event_type'), b'order-change')
                chunk = b'event: ' + event_name + b'\ndata: ' + data + b'\n\n'
            else:
                chunk = b': heartbeat\n\n'
            await send({'type': 'http.response.body', 'body': chunk, 'more_body': True})
        await send({'type': 'http.response.body', 'body': b'', 'more_body': False})
    except (asyncio.CancelledError, ConnectionError, OSError):
        pass
    finally:
        await pubsub.aclose() if hasattr(pubsub, 'aclose') else await pubsub.close()
        await client.aclose() if hasattr(client, 'aclose') else await client.close()
