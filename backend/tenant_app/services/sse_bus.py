"""Tenant-scoped Server-Sent Events.

REDIS_URL publishes to every server process. With no Redis, the event stays in
this process, which is enough for one Django or ASGI process.
"""
import json
import logging
from django.conf import settings

logger = logging.getLogger(__name__)

def redis_client():
    import redis
    url = getattr(settings, 'REDIS_URL', '')
    if not url:
        raise RuntimeError('REDIS_URL is required for SSE')
    # socket_timeout must exceed the pub/sub wait, or a quiet stream looks like a dropped connection.
    return redis.Redis.from_url(url, socket_connect_timeout=3, socket_timeout=30)

def channel_for(schema):
    return 'restroscans:sse:orders:' + schema

def publish_order_event(schema, payload):
    if not schema or schema == 'public':
        return
    url = getattr(settings, 'REDIS_URL', '') or ''
    if not url:
        from tenant_app.services.sse_stream import local_bus
        local_bus.publish(schema, payload)
        return
    try:
        redis_client().publish(channel_for(schema), json.dumps(payload, default=str))
    except Exception:
        logger.exception('SSE publish failed schema=%s', schema)


def publish_tenant_event(schema, event_type, **fields):
    """Send a tenant-scoped lightweight invalidation event over the existing Redis bus."""
    if not schema or schema == 'public':
        return
    publish_order_event(schema, {'event_type': event_type, **fields})
