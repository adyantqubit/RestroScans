"""Short lockout after repeated failed staff or owner sign-ins.

The counter lives in the Django cache. With the default local cache it applies
per process. Set REDIS_URL and a shared cache if several Django processes serve
login traffic.
"""

from django.core.cache import cache

LIMIT = 8
WINDOW_SECONDS = 15 * 60


def _key(bucket):
    return 'login-fail:%s' % bucket


def too_many_attempts(bucket):
    return (cache.get(_key(bucket)) or 0) >= LIMIT


def record_failure(bucket):
    key = _key(bucket)
    cache.set(key, (cache.get(key) or 0) + 1, WINDOW_SECONDS)


def clear_failures(bucket):
    cache.delete(_key(bucket))


def client_bucket(request, kind, identifier):
    address = (request.META.get('REMOTE_ADDR') or 'unknown')[:64]
    who = (identifier or '').strip().lower()[:120]
    return '%s:%s:%s' % (kind, address, who)
