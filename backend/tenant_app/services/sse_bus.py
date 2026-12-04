"""Redis transport for tenant-scoped Server-Sent Events."""
import json
import logging
from django.conf import settings

logger = logging.getLogger(__name__)

def redis_client():
    import redis
    url = getattr(settings, 'REDIS_URL', '')
    if not url:
        raise RuntimeError('REDIS_URL is required for SSE')
    return redis.Redis.from_url(url, socket_connect_timeout=3, socket_timeout=35)

def channel_for(schema):
    return 'restroscans:sse:orders:' + schema

def publish_order_event(schema, payload):
    if not getattr(settings, 'REDIS_URL', ''):
        return
    redis_client().publish(channel_for(schema), json.dumps(payload, default=str))


def publish_tenant_event(schema, event_type, **fields):
    """Send a tenant-scoped lightweight invalidation event over the existing Redis bus."""
    if not schema or schema == 'public':
        return
    publish_order_event(schema, {'event_type': event_type, **fields})
