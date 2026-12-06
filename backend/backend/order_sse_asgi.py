"""Non-blocking ASGI SSE endpoint. The ticket is tenant scoped and short lived."""
import asyncio

from django.conf import settings

from tenant_app.services.sse_stream import format_sse, origin_allowed, resolve_stream_schema
from tenant_app.services.sse_stream import EventSubscription
from tenant_app.services.ws_ticket import decode_ws_ticket


def _header(scope, name):
    target = name.encode('latin1')
    for key, value in scope.get('headers') or []:
        if key == target:
            return value.decode('latin1')
    return ''


async def send_response(send, status, body, extra_headers=None):
    headers = [(b'content-type', b'text/plain; charset=utf-8')]
    if extra_headers:
        headers.extend(extra_headers)
    await send({'type': 'http.response.start', 'status': status, 'headers': headers})
    await send({'type': 'http.response.body', 'body': body, 'more_body': False})


async def order_sse_asgi(scope, receive, send):
    host = _header(scope, 'host').split(':')[0].lower()
    origin = _header(scope, 'origin')
    cors = []
    if origin:
        if not origin_allowed(origin, host):
            await send_response(send, 403, b'Invalid origin')
            return
        cors = [
            (b'access-control-allow-origin', origin.encode('latin1')),
            (b'vary', b'Origin'),
        ]
    query = scope.get('query_string', b'').decode('utf-8', 'replace')
    ticket_value = ''
    for part in query.split('&'):
        if part.startswith('ticket='):
            from urllib.parse import unquote_plus
            ticket_value = unquote_plus(part.split('=', 1)[1])
            break
    ticket = decode_ws_ticket(ticket_value)
    if ticket is None:
        await send_response(send, 401, b'Invalid or expired SSE ticket', cors)
        return
    schema = await asyncio.to_thread(
        resolve_stream_schema,
        host,
        ticket.get('tenant'),
        getattr(settings, 'BASE_DOMAIN', 'restroscans.com'),
    )
    if schema is None:
        await send_response(send, 403, b'Invalid restaurant host', cors)
        return
    scope_id = ticket.get('order_id') or ''
    try:
        subscription = await asyncio.to_thread(EventSubscription, schema)
    except Exception:
        await send_response(send, 503, b'SSE transport unavailable', cors)
        return
    try:
        await send({
            'type': 'http.response.start',
            'status': 200,
            'headers': [
                (b'content-type', b'text/event-stream; charset=utf-8'),
                (b'cache-control', b'no-cache, no-transform'),
                (b'x-accel-buffering', b'no'),
                *cors,
            ],
        })
        await send({
            'type': 'http.response.body',
            'body': b': connected\nretry: 5000\n\n',
            'more_body': True,
        })
        loop = asyncio.get_running_loop()
        end = loop.time() + 210
        while loop.time() < end:
            try:
                payload = await asyncio.to_thread(subscription.read, 10)
            except (asyncio.CancelledError, ConnectionError, OSError):
                break
            if payload is None:
                chunk = b': heartbeat\n\n'
            else:
                frame = format_sse(payload, scope_id)
                if not frame:
                    continue
                chunk = frame.encode('utf-8')
            await send({'type': 'http.response.body', 'body': chunk, 'more_body': True})
        await send({'type': 'http.response.body', 'body': b'', 'more_body': False})
    except (asyncio.CancelledError, ConnectionError, OSError):
        pass
    finally:
        await asyncio.to_thread(subscription.close)
