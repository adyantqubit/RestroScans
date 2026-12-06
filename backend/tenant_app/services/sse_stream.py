"""Turn one tenant event bus into Server-Sent Events frames.

Staff tickets (blank order id) receive every event for that restaurant.
A customer ticket receives that order, plus menu availability.
A catalog ticket receives menu availability only.

Redis is used when REDIS_URL is set, so several server processes stay in sync.
One process with no Redis uses an in-memory bus instead.
"""

import json
import queue
import threading
import time

EVENT_NAMES = {
    'KitchenAvailabilityChanged': 'catalog-availability',
    'CatalogChanged': 'catalog-availability',
    'ReservationChanged': 'reservation-change',
    'TableStatusChanged': 'table-change',
    'CashHandoverChanged': 'cash-handover-change',
    'StaffAnnouncementChanged': 'staff-announcement-change',
}

CATALOG_EVENTS = ('KitchenAvailabilityChanged', 'CatalogChanged')
_CLOSED = object()


class LocalBus:
    def __init__(self):
        self._lock = threading.Lock()
        self._subscribers = {}

    def subscribe(self, schema):
        inbox = queue.Queue(maxsize=200)
        with self._lock:
            self._subscribers.setdefault(schema, set()).add(inbox)
        return inbox

    def unsubscribe(self, schema, inbox):
        with self._lock:
            subscribers = self._subscribers.get(schema)
            if not subscribers:
                return
            subscribers.discard(inbox)
            if not subscribers:
                self._subscribers.pop(schema, None)

    def publish(self, schema, payload):
        with self._lock:
            subscribers = list(self._subscribers.get(schema, ()))
        for inbox in subscribers:
            _offer(inbox, payload)


def _offer(inbox, payload):
    try:
        inbox.put_nowait(payload)
        return
    except queue.Full:
        pass
    try:
        inbox.get_nowait()
    except queue.Empty:
        pass
    try:
        inbox.put_nowait(payload)
    except queue.Full:
        pass


local_bus = LocalBus()


def resolve_stream_schema(host, ticket_tenant, base_domain='restroscans.com'):
    """Restaurant schema for this stream.

    A real restaurant host must match the ticket. Loopback, a LAN address, or a
    proxy that does not preserve the subdomain uses the signed ticket instead.
    EventSource cannot send an X-Tenant header.
    """
    from common.tenant_resolution import tenant_slug_from_host

    if not ticket_tenant or ticket_tenant == 'public':
        return None
    slug = tenant_slug_from_host(host, base_domain)
    if not slug or slug == ticket_tenant:
        return ticket_tenant
    # The host label can be the restaurant's tenant_name while the ticket stores schema_name.
    from tenant_schemas.utils import get_public_schema_name, schema_context

    from admin_app.models import Tenant

    with schema_context(get_public_schema_name()):
        tenant = Tenant.objects.filter(schema_name=slug).first() or Tenant.objects.filter(tenant_name=slug).first()
    if tenant is None or tenant.schema_name != ticket_tenant:
        return None
    return ticket_tenant


def event_visible(payload, scope):
    event_type = payload.get('event_type')
    if scope == '__public_catalog__':
        return event_type in CATALOG_EVENTS
    if event_type == 'StaffAnnouncementChanged':
        return scope == ''
    if event_type in CATALOG_EVENTS:
        return True
    if scope and str(payload.get('order_id') or '') != str(scope):
        return False
    return True


def format_sse(payload, scope):
    """One SSE message, or None when this listener must not see the event."""
    if not isinstance(payload, dict) or not event_visible(payload, scope):
        return None
    name = EVENT_NAMES.get(payload.get('event_type'), 'order-change')
    data = json.dumps(payload, default=str, separators=(',', ':'))
    lines = []
    event_id = payload.get('event_id')
    if event_id:
        lines.append('id: %s' % event_id)
    lines.append('event: %s' % name)
    lines.append('data: %s' % data)
    lines.append('')
    lines.append('')
    return '\n'.join(lines)


def origin_allowed(origin, host):
    """Browsers on another port of the same restaurant, or local dev, may listen."""
    if not origin:
        return True
    from urllib.parse import urlsplit

    from common.tenant_resolution import is_private_address

    try:
        parsed = urlsplit(origin)
    except ValueError:
        return False
    if parsed.scheme not in ('http', 'https'):
        return False
    origin_host = (parsed.hostname or '').lower()
    request_host = (host or '').split(':')[0].lower()
    if origin_host == request_host:
        return True
    return is_private_address(origin_host) and is_private_address(request_host)


class EventSubscription:
    """Blocking reader. ``read`` returns a payload dict, or None on timeout."""

    def __init__(self, schema):
        from django.conf import settings

        self.schema = schema
        self._redis = None
        self._pubsub = None
        self._inbox = None
        url = getattr(settings, 'REDIS_URL', '') or ''
        if url:
            from tenant_app.services.sse_bus import channel_for, redis_client

            client = redis_client()
            try:
                client.ping()
                pubsub = client.pubsub(ignore_subscribe_messages=True)
                pubsub.subscribe(channel_for(schema))
            except Exception:
                try:
                    client.close()
                except Exception:
                    pass
                raise
            self._redis = client
            self._pubsub = pubsub
        else:
            self._inbox = local_bus.subscribe(schema)

    def read(self, timeout):
        if self._inbox is not None:
            try:
                payload = self._inbox.get(timeout=timeout)
            except queue.Empty:
                return None
            if payload is _CLOSED:
                return None
            return payload
        message = self._pubsub.get_message(timeout=timeout)
        if not message or message.get('type') != 'message':
            return None
        raw = message.get('data')
        if isinstance(raw, bytes):
            raw = raw.decode('utf-8', 'replace')
        try:
            payload = json.loads(raw)
        except (ValueError, TypeError):
            return None
        return payload if isinstance(payload, dict) else None

    def close(self):
        if self._inbox is not None:
            local_bus.unsubscribe(self.schema, self._inbox)
            _offer(self._inbox, _CLOSED)
            self._inbox = None
        if self._pubsub is not None:
            try:
                self._pubsub.close()
            except Exception:
                pass
            self._pubsub = None
        if self._redis is not None:
            try:
                self._redis.close()
            except Exception:
                pass
            self._redis = None


def iter_sse(schema, scope, lifetime=210):
    """Connected comment, then events and heartbeats for ``lifetime`` seconds."""
    subscription = EventSubscription(schema)
    started = time.monotonic()
    try:
        yield ': connected\nretry: 5000\n\n'
        while time.monotonic() - started < lifetime:
            payload = subscription.read(10)
            if payload is None:
                yield ': heartbeat\n\n'
                continue
            frame = format_sse(payload, scope)
            if frame:
                yield frame
    finally:
        subscription.close()
