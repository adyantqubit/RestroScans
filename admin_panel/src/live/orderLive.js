import { useEffect } from 'react';
import axios from 'axios';
import API from '../http/http_client';
import config from '../config/config';
import { isPlacedOrder } from './orderAlerts';

const STORE = 'orderNotices';
const ORDER_SCREENS = [
  /^\/Dashboard$/,
  /^\/waiterDashboard$/,
  /^\/Order$/,
  /^\/OrderItem$/,
  /^\/update-order\//,
  /^\/update-order-item\//,
];

export function isOrderScreen(path) {
  return ORDER_SCREENS.some((pattern) => pattern.test(path || ''));
}

export function readNotices() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(STORE) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

export function unreadCount() {
  return readNotices().filter((notice) => !notice.seen).length;
}

export function markNoticesSeen() {
  const notices = readNotices().map((notice) => ({ ...notice, seen: true }));
  sessionStorage.setItem(STORE, JSON.stringify(notices));
  window.dispatchEvent(new Event('order-notices'));
}

let chimeContext = null;

export function playChime(kind) {
  if (typeof window === 'undefined') return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  if (!chimeContext) chimeContext = new AudioContext();
  if (chimeContext.state === 'suspended') chimeContext.resume();
  const notes = kind === 'kitchen' ? [523, 784] : [392, 523];
  notes.forEach((frequency, index) => {
    const start = chimeContext.currentTime + index * 0.16;
    const tone = chimeContext.createOscillator();
    const level = chimeContext.createGain();
    tone.type = 'sine';
    tone.frequency.value = frequency;
    level.gain.setValueAtTime(0.0001, start);
    level.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
    level.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    tone.connect(level).connect(chimeContext.destination);
    tone.start(start);
    tone.stop(start + 0.24);
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!chimeContext) chimeContext = new AudioContext();
    if (chimeContext.state === 'suspended') chimeContext.resume();
  });
}

function remember(event) {
  if (!isPlacedOrder(event) && isOrderScreen(window.location.pathname)) return;
  const notices = readNotices().filter((notice) => notice.id !== event.id);
  notices.unshift({ ...event, seen: false });
  sessionStorage.setItem(STORE, JSON.stringify(notices.slice(0, 40)));
  window.dispatchEvent(new Event('order-notices'));
}

function tenantName() {
  try {
    return JSON.parse(localStorage.getItem('tenantInfo') || '{}').tenant_name || '';
  } catch (err) {
    return '';
  }
}

/** One SSE connection per authenticated admin; no historical replay or hot polling. */
export function useOrderLive(enabled) {
  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;
    let stream = null;
    let reconnect = null;
    let refreshTimer = null;
    let attempts = 0;
    let lastId = 0;
    let ticketInFlight = false;
    const connect = async () => {
      if (stopped || ticketInFlight || stream) return;
      ticketInFlight = true;
      try {
        const response = await API.post('/api/v1/staff-live-ticket/', {}, { timeout: 10000 });
        if (stopped) return;
        const ticket = response?.data?.data?.ticket;
        if (!ticket) throw new Error('Missing SSE ticket');
        const url = `${config.apiBaseURL}/order-events/stream/?${new URLSearchParams({ ticket })}`;
        const source = new EventSource(url);
        stream = source;
        source.onopen = () => { attempts = 0; window.dispatchEvent(new Event('restro-announcements-updated')); };
        source.addEventListener('staff-announcement-change', () => window.dispatchEvent(new Event('restro-announcements-updated')));
        source.addEventListener('order-change', (message) => {
          if (stopped) return;
          let payload;
          try { payload = JSON.parse(message.data); } catch (err) { return; }
          const id = Number(payload.event_id || 0);
          if (id && id <= lastId) return;
          if (id) lastId = id;
          const event = { ...payload, id: id || Date.now() };
          window.dispatchEvent(new CustomEvent('order-live', { detail: event }));
          remember(event);
        });
        source.addEventListener('reservation-change', (message) => {
          if (stopped) return;
          try { window.dispatchEvent(new CustomEvent('restro-reservation-updated', { detail: JSON.parse(message.data) })); } catch (_) {}
        });
        source.addEventListener('table-change', (message) => {
          if (stopped) return;
          try { window.dispatchEvent(new CustomEvent('restro-table-updated', { detail: JSON.parse(message.data) })); } catch (_) {}
        });
        source.addEventListener('cash-handover-change', (message) => {
          if (stopped) return;
          try { window.dispatchEvent(new CustomEvent('restro-cash-handover-updated', { detail: JSON.parse(message.data) })); } catch (_) {}
        });
        source.addEventListener('catalog-availability', (message) => {
          if (stopped) return;
          try {
            const event = JSON.parse(message.data);
            window.dispatchEvent(new CustomEvent('restro-availability-updated', { detail: event }));
          } catch (_) { /* Ignore invalid payload. */ }
        });
        source.onerror = () => {
          source.close();
          if (stream === source) stream = null;
          scheduleReconnect();
        };
      } catch (err) {
        scheduleReconnect();
      } finally {
        ticketInFlight = false;
      }
    };
    const scheduleReconnect = () => {
      if (stopped || reconnect) return;
      const delay = Math.min(30000, 3000 * 2 ** Math.min(attempts++, 4));
      reconnect = setTimeout(() => { reconnect = null; connect(); }, delay);
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(reconnect);
      clearTimeout(refreshTimer);
      if (stream) stream.close();
    };
  }, [enabled]);
}

/** Staff-only SSE connection. Uses the existing tenant-scoped ticket endpoint and
 * broadcasts the same order-live event consumed by the existing staff screens.
 * This hook must only run after a successful staff login.
 */
export function useStaffOrderLive(session, enabled = true) {
  const token = enabled ? session?.token : null;
  const tenant = enabled ? session?.tenant : null;
  useEffect(() => {
    if (!token || !tenant) return undefined;
    let stopped = false;
    let source = null;
    let retry = null;
    let attempts = 0;
    let lastId = 0;
    let connecting = false;

    const scheduleReconnect = () => {
      if (stopped || retry) return;
      const delay = Math.min(30000, 3000 * (2 ** Math.min(attempts++, 4)));
      retry = window.setTimeout(() => {
        retry = null;
        connect();
      }, delay);
    };
    const connect = async () => {
      if (stopped || connecting || source) return;
      connecting = true;
      try {
        const response = await axios.post(
          `${config.apiBaseURL}/staff-live-ticket/`,
          {},
          {
            timeout: 10000,
            headers: { Authorization: `Bearer ${token}`, 'X-Tenant': tenant },
          }
        );
        if (stopped) return;
        const ticket = response?.data?.data?.ticket;
        if (!ticket) throw new Error('Staff SSE ticket unavailable');
        const stream = new EventSource(
          `${config.apiBaseURL}/order-events/stream/?${new URLSearchParams({ ticket })}`
        );
        source = stream;
        stream.onopen = () => { attempts = 0; window.dispatchEvent(new Event('restro-announcements-updated')); };
        stream.addEventListener('staff-announcement-change', () => window.dispatchEvent(new Event('restro-announcements-updated')));
        stream.addEventListener('order-change', (message) => {
          if (stopped) return;
          let payload;
          try { payload = JSON.parse(message.data); } catch (_) { return; }
          const id = Number(payload.event_id || 0);
          if (id && id <= lastId) return;
          if (id) lastId = id;
          const event = { ...payload, id: id || Date.now() };
          window.dispatchEvent(new CustomEvent('order-live', { detail: event }));
          remember(event);
        });
        stream.addEventListener('reservation-change', (message) => {
          if (stopped) return;
          try { window.dispatchEvent(new CustomEvent('restro-reservation-updated', { detail: JSON.parse(message.data) })); } catch (_) {}
        });
        stream.addEventListener('table-change', (message) => {
          if (stopped) return;
          try { window.dispatchEvent(new CustomEvent('restro-table-updated', { detail: JSON.parse(message.data) })); } catch (_) {}
        });
        stream.addEventListener('cash-handover-change', (message) => {
          if (stopped) return;
          try { window.dispatchEvent(new CustomEvent('restro-cash-handover-updated', { detail: JSON.parse(message.data) })); } catch (_) {}
        });
        stream.addEventListener('catalog-availability', (message) => {
          if (stopped) return;
          try {
            const event = JSON.parse(message.data);
            window.dispatchEvent(new CustomEvent('restro-availability-updated', { detail: event }));
          } catch (_) { /* Ignore invalid payload. */ }
        });
        stream.onerror = () => {
          stream.close();
          if (source === stream) source = null;
          scheduleReconnect();
        };
      } catch (_) {
        scheduleReconnect();
      } finally {
        connecting = false;
      }
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      if (source) source.close();
    };
  }, [token, tenant]);
}
