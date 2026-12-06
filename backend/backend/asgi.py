"""ASGI entry. HTTP stays on Django. WebSockets are added when Channels is installed."""

import logging
import os

from django.core.asgi import get_asgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')

django_asgi = get_asgi_application()

try:
    from channels.routing import ProtocolTypeRouter, URLRouter
    from tenant_app.routing import websocket_urlpatterns

    application = ProtocolTypeRouter({
        'http': django_asgi,
        'websocket': URLRouter(websocket_urlpatterns),
    })
except Exception:
    logging.getLogger('custom_logger').exception('WebSocket routing is unavailable')
    application = django_asgi

# Serve SSE outside Django's synchronous StreamingHttpResponse so it never
# consumes a Django thread while waiting for Redis messages.
from backend.order_sse_asgi import order_sse_asgi
_django_application = application

async def application(scope, receive, send):
    if scope['type'] == 'http' and scope.get('path', '').rstrip('/') == '/api/v1/order-events/stream':
        return await order_sse_asgi(scope, receive, send)
    return await _django_application(scope, receive, send)
