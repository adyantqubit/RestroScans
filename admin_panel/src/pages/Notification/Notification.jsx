import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import httpClient from '../../http/http_client';
import config from '../../config/config';
import Screen from '../../components/erp/Screen';
import { formatInDate, formatInDateTime } from '../../utils/indiaDate';
import { useAnnouncements } from '../../live/announcements';
import { markNoticesSeen } from '../../live/orderLive';
import './Notification.css';

const audiences = { all: 'All staff', waiters: 'Waiters', kitchen: 'Kitchen', managers: 'Managers' };

function whenLabel(value) {
  const full = formatInDateTime(value);
  if (!full) return '';
  const [date, ...rest] = full.split(' ');
  return date === formatInDate(new Date()) ? rest.join(' ') : date;
}

function detailLine(notice) {
  const body = String(notice.summary || '')
    .replaceAll(' -> ', ' to ')
    .replace(/^Order\s+\S+\s*/i, '')
    .trim();
  if (/^status\s+/i.test(body)) return body.replace(/^status\s+/i, 'Status ');
  if (/^payment\s+/i.test(body)) return body.replace(/^payment\s+/i, 'Payment ');
  if (/^items updated$/i.test(body)) return 'Items updated';
  if (/^placed for table\s+/i.test(body)) return `New order · table ${body.replace(/^placed for table\s+/i, '')}`;
  if (/^table\s+/i.test(body)) return `Moved to table ${body.replace(/^table\s+/i, '')}`;
  return body || 'Order updated';
}

function statusClass(status) {
  const key = String(status || '').toLowerCase();
  if (key === 'placed') return 'nt-placed';
  if (key === 'confirm') return 'nt-confirm';
  if (key === 'cooked') return 'nt-cooked';
  if (key === 'served') return 'nt-served';
  if (key === 'cancelled') return 'nt-cancelled';
  return '';
}

function groupOrders(events) {
  const groups = [];
  const seen = new Map();
  events.forEach((event) => {
    const key = event.order_id || event.id;
    const existing = seen.get(key);
    if (existing) {
      existing.updates += 1;
      return;
    }
    const group = { ...event, updates: 1 };
    seen.set(key, group);
    groups.push(group);
  });
  return groups;
}

export default function Notification({ staffMode = false }) {
  const navigate = useNavigate();
  const { rows, error, markSeen } = useAnnouncements();
  const [orders, setOrders] = useState([]);
  const [ordersError, setOrdersError] = useState('');
  const [loadingOrders, setLoadingOrders] = useState(true);
  const grouped = useMemo(() => groupOrders(orders), [orders]);

  useEffect(() => { markSeen(); }, [rows]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        let session = {};
        if (staffMode) {
          try { session = JSON.parse(sessionStorage.getItem('restroStaffSession') || '{}') || {}; } catch (_) { session = {}; }
        }
        const response = staffMode
          ? await axios.get('/api/v1/order-events/', {
            baseURL: config.staticBaseURL,
            params: { recent: 1 },
            timeout: 20000,
            headers: { Authorization: `Bearer ${session.token || ''}`, 'X-Tenant': session.tenant || '' },
          })
          : await httpClient.get('/api/v1/order-events/', { params: { recent: 1 } });
        if (!active) return;
        setOrders(response.data?.data?.events || []);
        setOrdersError('');
      } catch (_) {
        if (active) setOrdersError('Orders could not be loaded.');
      } finally {
        if (active) setLoadingOrders(false);
      }
    };
    markNoticesSeen();
    load();
    window.addEventListener('order-notices', load);
    return () => {
      active = false;
      window.removeEventListener('order-notices', load);
    };
  }, [staffMode]);

  const openOrder = (notice) => {
    if (staffMode) {
      navigate('/Order');
      return;
    }
    navigate('/Order', notice.order_pk ? { state: { focusedOrderId: notice.order_pk } } : undefined);
  };

  return (
    <Screen title="Notifications">
      <div className="nt-grid">
        <section className="nt-col">
          <div className="nt-head">
            <h3>Announcements</h3>
            <span className="nt-count">{rows.length}</span>
          </div>
          {error && <p className="nt-alert" role="alert">{error}</p>}
          {!rows.length && !error && <p className="nt-empty">No announcements.</p>}
          <div className="nt-list">
            {rows.map((item) => (
              <article className="nt-note" key={item.id}>
                <strong className="nt-title">{item.title}</strong>
                <time className="nt-time">{whenLabel(item.updated_at)}</time>
                <p>{item.message}</p>
                <small>
                  {[item.priority === 'urgent' ? 'Urgent' : '', audiences[item.recipients], item.sender].filter(Boolean).join(' · ')}
                </small>
              </article>
            ))}
          </div>
        </section>
        <section className="nt-col">
          <div className="nt-head">
            <h3>Orders</h3>
            <span className="nt-count">{loadingOrders ? '…' : grouped.length}</span>
          </div>
          {ordersError && <p className="nt-alert" role="alert">{ordersError}</p>}
          {loadingOrders && !ordersError && <p className="nt-empty">Loading…</p>}
          {!loadingOrders && !ordersError && !grouped.length && <p className="nt-empty">No orders yet.</p>}
          <div className="nt-list">
            {grouped.map((notice) => (
              <button className="nt-row" type="button" key={notice.order_id || notice.id} onClick={() => openOrder(notice)}>
                <span className={`nt-pill ${statusClass(notice.order_status)}`}>{notice.order_status || 'Order'}</span>
                <strong className="nt-title">{notice.order_id || 'Order'}</strong>
                <time className="nt-time">{whenLabel(notice.created_at)}</time>
                <span className="nt-detail">
                  {detailLine(notice)}
                  {notice.payment_status ? ` · ${notice.payment_status}` : ''}
                  {notice.updates > 1 ? ` · ${notice.updates} updates` : ''}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </Screen>
  );
}
