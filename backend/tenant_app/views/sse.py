"""Authenticated, tenant-isolated SSE stream.

ASGI (see backend/order_sse_asgi.py) serves this path without holding a Django
worker. This view is the same stream for a WSGI server such as runserver.
"""
import logging

from django.conf import settings
from django.http import HttpResponse, StreamingHttpResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET

from ..services.sse_stream import iter_sse, resolve_stream_schema
from ..services.ws_ticket import decode_ws_ticket

logger = logging.getLogger('custom_logger')


@never_cache
@require_GET
def order_event_stream(request, tenant=None):
    ticket = decode_ws_ticket(request.GET.get('ticket', ''))
    if ticket is None:
        return HttpResponse('Invalid or expired SSE ticket', status=401)
    schema = resolve_stream_schema(
        request.get_host(),
        ticket.get('tenant'),
        getattr(settings, 'BASE_DOMAIN', 'restroscans.com'),
    )
    if schema is None:
        return HttpResponse('Invalid restaurant host', status=403)
    try:
        stream = iter_sse(schema, ticket.get('order_id') or '')
        next(stream)  # Open Redis or the local bus before the first byte. Failures become 503.
    except Exception:
        logger.exception('SSE stream failed to open schema=%s', schema)
        return HttpResponse('SSE transport unavailable', status=503)

    def body():
        try:
            yield ': connected\nretry: 5000\n\n'
            for chunk in stream:
                yield chunk
        finally:
            stream.close()

    response = StreamingHttpResponse(body(), content_type='text/event-stream; charset=utf-8')
    response['Cache-Control'] = 'no-cache, no-transform'
    response['X-Accel-Buffering'] = 'no'
    return response
