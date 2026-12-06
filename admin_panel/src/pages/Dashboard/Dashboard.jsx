import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import { FiArrowUpRight, FiBookOpen, FiTag, FiBox, FiCalendar, FiCreditCard, FiDollarSign, FiRefreshCw, FiShoppingBag, FiUsers } from 'react-icons/fi';
import { hasFeature } from '../../plans';
import httpClient from '../../http/http_client';
import siteConfig from '../../config/config';
import NewOrderDesk from '../Order/user_interface/components/NewOrderDesk';
import './Dashboard.css';
import { formatInDateTime } from '../../utils/indiaDate';

// Shared UI: the original Owner Dashboard accordion markup and CSS selectors.
function DashboardAccordion({ title, subtitle, expanded, onToggle, children, className = '' }) {
  return (
    <section className={`od-panel od-dashboard-accordion ${className}`.trim()}>
      {onToggle ? <button type="button" className="od-dashboard-accordion-toggle" aria-expanded={expanded} onClick={onToggle}>
        <span className="od-dashboard-accordion-label">
          <strong>{title}</strong>
          {subtitle && <small>{subtitle}</small>}
        </span>
        <strong>{expanded ? '▲ Collapse' : '▼ Expand'}</strong>
      </button> : <div className="od-dashboard-accordion-toggle" style={{ cursor: 'default' }}><span className="od-dashboard-accordion-label"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</span></div>}
      {expanded && <div className="od-dashboard-accordion-content">{children}</div>}
    </section>
  );
}


// Original table operations logic, API, and real-time listeners, shared by both roles.
function StaffTableDashboard({ session, onOrders, canManageKitchen = false, canEditOrders = true, adminMode = false }) {
  const adminSession = adminMode ? {
    token: localStorage.getItem('token'),
    tenant: localStorage.getItem('tenantName') || (() => {
      try { return JSON.parse(localStorage.getItem('tenantInfo') || '{}').tenant_name || ''; }
      catch (_) { return ''; }
    })(),
  } : null;
  const authSession = adminMode ? adminSession : session;
  const [data, setData] = useState({ floors: [], tables: [] });
  const [selected, setSelected] = useState(null);
  const tableActionsRef = useRef(null);
  const [tableSelectionVersion, setTableSelectionVersion] = useState(0);
  useEffect(() => {
    if (!tableSelectionVersion) return;
    tableActionsRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center',
      inline: 'nearest',
    });
  }, [tableSelectionVersion]);
  const [ordering, setOrdering] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const call = useCallback(async (method, payload) => {
    const response = await axios({
      method, baseURL: siteConfig.staticBaseURL, url: '/api/v1/workforce/staff-tables/',
      headers: { Authorization: `Bearer ${authSession?.token}`, 'X-Tenant': authSession?.tenant }, data: payload
    });
    return response.data;
  }, [authSession?.token, authSession?.tenant]);
  const reload = useCallback(() => call('get').then(setData).catch(e => setError(e.response?.data?.error || 'Unable to load tables')), [call]);
  useEffect(() => {
    reload();
    let pending = false;
    const onEvent = () => {
      if (pending) return;
      pending = true;
      Promise.resolve(reload()).finally(() => { pending = false; });
    };
    window.addEventListener("order-live", onEvent);
    window.addEventListener("restro-table-updated", onEvent);
    window.addEventListener("restro-availability-updated", onEvent);
    return () => {
      window.removeEventListener("order-live", onEvent);
      window.removeEventListener("restro-table-updated", onEvent);
      window.removeEventListener("restro-availability-updated", onEvent);
    };
  }, [reload]);
  const floorGroups = useMemo(() => {
    const tables = Array.isArray(data.tables) ? data.tables : [];
    const configured = Array.isArray(data.floors) ? data.floors : [];
    const groups = new Map();
    const normalizeName = (name) => {
      const label = String(name || '').trim();
      return !label || /^(direct(?:\s*\/\s*ground)?|ground(?:\s*floor)?)$/i.test(label) ? 'Ground Floor' : label;
    };
    const byId = new Map(configured.map(f => [String(f.id), normalizeName(f.name)]));
    for (const table of tables) {
      const id = table.floor_id == null ? 'ground' : String(table.floor_id);
      const name = id === 'ground' ? 'Ground Floor' : byId.get(id) || normalizeName(table.floor_name);
      if (!groups.has(id)) groups.set(id, { id, name, tables: [] });
      groups.get(id).tables.push(table);
    }
    const rank = name => {
      if (/^ground floor$/i.test(name)) return 0;
      const names = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
      const lower = name.toLowerCase();
      const word = names.findIndex(n => lower.startsWith(n + ' floor'));
      if (word !== -1) return word + 1;
      const numeric = lower.match(/^(\d+)(?:st|nd|rd|th)?\s*floor/);
      return numeric ? Number(numeric[1]) : 1000;
    };
    for (const group of groups.values()) {
      group.tables.sort((a, b) => {
        const aHasOrder = Boolean(a.order);
        const bHasOrder = Boolean(b.order);
        if (aHasOrder !== bHasOrder) return aHasOrder ? -1 : 1;
        if (!aHasOrder) return 0;
        const aTime = Date.parse(a.order?.date || '') || Number.MAX_SAFE_INTEGER;
        const bTime = Date.parse(b.order?.date || '') || Number.MAX_SAFE_INTEGER;
        return aTime - bTime || String(a.order?.order_id || '').localeCompare(String(b.order?.order_id || ''));
      });
    }
    return [...groups.values()].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  }, [data.floors, data.tables]);
  const count = s => data.tables.filter(t => t.status === s).length;
  async function setStatus(status) {
    setBusy(true); setError('');
    try { await call('post', { action: 'status', table_id: selected.id, status }); setSelected(null); await reload() }
    catch (e) { setError(e.response?.data?.error || 'Unable to update table') }
    finally { setBusy(false) }
  }
  if (ordering && selected) return <section className="stdOrder spAdminReuse"><button className="stdBack" onClick={() => setOrdering(false)}>← Back to tables</button><NewOrderDesk staffSession={authSession} adminMode={adminMode} selectedTable={selected} onBack={() => { setOrdering(false); setSelected(null); reload(); if (onOrders) onOrders() }} /></section>;
  return <div className="stdRoot">
    <div className="stdHeading"><div><span>RESTAURANT OPERATIONS</span><h1>{adminMode ? 'Floor & Table Operations' : ''}</h1><p>Select a floor and table to manage seating or take an order.</p></div><button onClick={reload}>Refresh</button></div>
    {error && <p className="stdError">{error}</p>}
    <div className="stdStats"><div><strong>{data.tables.length}</strong><span>Total Tables</span></div><div><strong>{count('available')}</strong><span className="stdStatLabel"><i className="stdDot stdDotGreen" />Available</span></div><div><strong>{count('reserved')}</strong><span className="stdStatLabel"><i className="stdDot stdDotYellow" />Reserved</span></div><div><strong>{count('unavailable')}</strong><span className="stdStatLabel"><i className="stdDot stdDotRed" />Unavailable</span></div></div>
    {data.unavailable_items?.length > 0 && <div className="stdAvailabilityAlert" role="status">Kitchen alert · Unavailable now: {data.unavailable_items.map(x => x.name).join(', ')}</div>}
    <div className="stdFloorGroups">{floorGroups.map(group => <section className="stdFloorSection" key={group.id} aria-label={`${group.name} tables`}>
      <div className="stdFloorHeading"><h2>{group.name}</h2><span>{group.tables.length} {group.tables.length === 1 ? 'Table' : 'Tables'}</span></div>
      <div className="stdGrid">{group.tables.map(t => <button key={t.id} type="button" className={`stdTable ${t.status} ${selected?.id === t.id ? 'selected' : ''}`} onClick={() => { setSelected(t); setTableSelectionVersion(v => v + 1); }} aria-label={`${group.name}, ${t.name}, ${t.status}`}><span className="stdTableIcon" aria-hidden="true">▣</span><strong>{t.name}</strong><span className="stdTableStatus">{t.status === 'available' ? 'Available' : t.status === 'occupied' ? 'Occupied' : t.status === 'reserved' ? 'Reserved' : 'Unavailable'}</span>{t.order && <><small className="stdTableOrder">Order: {t.order.order_id}</small><small className="stdTableDate">{t.order.date ? formatInDateTime(t.order.date) : 'Date unavailable'}</small></>}</button>)}</div>
    </section>)}</div>
    {!floorGroups.length && <p>No tables available. Add them from Admin → Floors & Tables.</p>}
    {selected && <section className="stdActions" ref={tableActionsRef}><div><h2>{selected.floor_name} · {selected.name}</h2><p>Current status: {selected.status}{selected.order ? ` · ${selected.order.order_id}` : ''}</p></div><div className="stdActionButtons">{canEditOrders && selected.status !== 'unavailable' && !selected.order && <button onClick={() => setOrdering(true)}>+ Take Order</button>}{selected.order && <button onClick={() => onOrders?.(selected.order.id)}>View Orders</button>}{/* {canEditOrders && selected.status === 'available' && <button disabled={busy} onClick={() => setStatus('occupied')}>Mark Occupied</button>} */}{canEditOrders && selected.status === 'occupied' && !selected.order && <button disabled={busy} onClick={() => setStatus('available')}>Mark Available</button>}{canEditOrders && selected.status === 'available' && !selected.order && <button disabled={busy} onClick={() => setStatus('reserved')}>Reserve Table</button>}{canEditOrders && selected.status === 'reserved' && !selected.order && <button disabled={busy} onClick={() => setStatus('available')}>Release Reservation</button>}{canEditOrders && !selected.order && selected.status !== 'reserved' && <button disabled={busy} onClick={() => setStatus(selected.status === 'unavailable' ? 'available' : 'unavailable')}>{selected.status === 'unavailable' ? 'Enable Table' : 'Mark Unavailable'}</button>}<button className="stdLight" onClick={() => setSelected(null)}>Close</button></div></section>}
  </div>;
}


// Original waiter tracking logic, API, and live updates.
function WaiterTracking({ session = null }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);
  const dirty = useRef(false);
  const mounted = useRef(false);
  const load = useCallback(async () => {
    if (inFlight.current) { dirty.current = true; return; }
    inFlight.current = true;
    setLoading(true);
    try {
      // Owner uses the same authenticated client as OwnerDashboard; staff uses its own JWT.
      const response = session?.token && session?.tenant
        ? await axios.get(`${siteConfig.staticBaseURL}/api/v1/waiter-tracking/`, {
          headers: { Authorization: `Bearer ${session.token}`, 'X-Tenant': session.tenant },
          timeout: 20000,
        })
        : await httpClient.get('/api/v1/waiter-tracking/', { timeout: 20000 });
      if (mounted.current) setData(response.data);
      if (mounted.current) setError('');
    } catch (err) { if (mounted.current) setError(err?.response?.data?.error || err?.response?.data?.message || `Unable to load waiter tracking${err?.response?.status ? ` (HTTP ${err.response.status})` : ''}.`); }
    finally {
      inFlight.current = false;
      if (mounted.current) setLoading(false);
      if (dirty.current && mounted.current) { dirty.current = false; window.dispatchEvent(new Event('waiter-tracking-reload')); }
    }
  }, [session?.token, session?.tenant]);
  useEffect(() => {
    mounted.current = true;
    load(); // Initial snapshot only. Live changes arrive over the shared SSE stream.
    let timer = null;
    const refresh = () => {
      if (timer) return;
      timer = window.setTimeout(() => { timer = null; load(); }, 1200);
    };
    window.addEventListener('order-live', refresh);
    window.addEventListener('waiter-tracking-reload', refresh);
    return () => {
      mounted.current = false;
      window.clearTimeout(timer);
      window.removeEventListener('order-live', refresh);
      window.removeEventListener('waiter-tracking-reload', refresh);
    };
  }, [load]);
  return <div className="od-waiter-tracking">
    <div className="od-panel-head"><h3>Waiter Tracking</h3><button type="button" onClick={load} disabled={loading}>{loading ? 'Refreshing...' : 'Refresh'}</button></div>
    {error && <p role="alert" className="od-error">{error}</p>}
    {data && <>
      <div className="od-stats od-waiter-stats">
        {[['Total Waiters', data.total_waiters], ['Engaged Waiters', data.engaged_waiters], ['Available Waiters', data.available_waiters], ['Active Orders', data.active_orders]].map(([label, value]) => <div className="od-stat-link" key={label}><div className="od-stat od-blue"><div className="od-stat-top"><span>{label}</span></div><strong>{value}</strong></div></div>)}
      </div>
      <div className="od-table-scroll"><table className="od-table"><thead><tr><th>Waiter</th><th>Tables Handling</th><th>Active Orders</th><th>Completed Today</th><th>Status</th></tr></thead><tbody>
        {data.waiters?.length ? data.waiters.map(w => <tr key={w.id}><td><strong>{w.name}</strong><small>{w.role}</small></td><td>{w.tables.length ? w.tables.join(', ') : 'Unassigned'}</td><td>{w.active_orders}</td><td>{w.completed_today}</td><td><span className="od-pill">{w.active_orders ? 'Engaged' : 'Available'}</span></td></tr>) : <tr><td colSpan="5">No active waiters found.</td></tr>}
      </tbody></table></div>
      <p className="od-note">Table handling is based on orders placed by authenticated waiters. QR orders without a waiter remain unassigned.</p>
    </>}
  </div>;
}


// Original owner metrics, charts, and dashboard content.
const currency = (value) => '₹' + Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const num = (value) => Number(value || 0).toLocaleString('en-IN');
const dateTime = (value) => value ? formatInDateTime(value) : '—';
const time = (value) => value ? String(value).slice(0, 5) : '—';

function Stat({ title, value, note, icon: Icon, link, tone = 'blue' }) {
  const content = <div className={'od-stat od-' + tone}><div className="od-stat-top"><span>{title}</span><Icon /></div><strong>{value}</strong><small>{note}</small></div>;
  return link ? <Link className="od-stat-link" to={link}>{content}</Link> : <div className="od-stat-link">{content}</div>;
}

function Panel({ title, link, children }) {
  return <section className="od-panel"><div className="od-panel-head"><h3>{title}</h3>{link && <Link to={link}>View all <FiArrowUpRight /></Link>}</div>{children}</section>;
}

function OwnerDashboard({ staffSession = null, overviewOnly = false, features = [] }) {
  const navigate = useNavigate();
  const [showWaiterTracking, setShowWaiterTracking] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadingRef = useRef(false);
  const lastRefreshRef = useRef(0);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    if (loadingRef.current) {
      return;
    }
    loadingRef.current = true;
    lastRefreshRef.current = Date.now();
    setLoading(true);
    setError('');
    try {
      const res = staffSession ? await (await import('axios')).default.get('/api/v1/owner-dashboard/', { baseURL: (await import('../../config/config')).default.staticBaseURL, timeout: 15000, headers: { Authorization: `Bearer ${staffSession.token}`, 'X-Tenant': staffSession.tenant } }) : await httpClient.get('/api/v1/owner-dashboard/', { timeout: 15000 });
      if (mountedRef.current) setData(res.data);
    } catch (err) {
      if (mountedRef.current) {
        setError(err?.response?.data?.error || err?.response?.data?.detail || 'Could not load dashboard. Please try again.');
      }
    } finally {
      loadingRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  }, [staffSession?.token, staffSession?.tenant]);

  useEffect(() => {
    mountedRef.current = true;
    load();
    let refreshTimer = null;
    const refresh = () => {
      if (refreshTimer) return;
      const elapsed = Date.now() - lastRefreshRef.current;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        if (loadingRef.current) return;
        load();
      }, Math.max(1000, 3000 - elapsed));
    };
    const enabled = code => staffSession ? features.includes(code) : hasFeature(code);
    const events = [...(enabled('order') ? ['order-live', 'restro-table-updated'] : []), ...(enabled('reservation') ? ['restro-reservation-updated'] : [])];
    events.forEach(event => window.addEventListener(event, refresh));
    return () => {
      mountedRef.current = false;
      clearTimeout(refreshTimer);
      events.forEach(event => window.removeEventListener(event, refresh));
    };
  }, [load, staffSession?.token, features.join(',')]);

  const sales = data?.sales;
  const staff = data?.staff;
  const reservations = data?.reservations;
  const expenses = data?.expenses;
  const feature = (code) => Array.isArray(data?.features) && data.features.includes(code);
  const max = Math.max(1, ...(sales?.trend || []).map((x) => Number(x.amount || 0)));

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date((data?.date || new Date().toISOString().slice(0, 10)) + 'T12:00:00');
    d.setDate(d.getDate() - 6 + i);
    const key = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    return {
      date: key,
      label: d.toLocaleDateString('en-IN', { weekday: 'short' }),
      amount: sales?.trend?.find((x) => x.date === key)?.amount || 0
    };
  });

  return <div className="od-page">
    <div className="od-heading">
      <div>
        <span className="od-eyebrow">RESTAURANT CONTROL CENTER</span>
        <h1>{overviewOnly ? "Revenue & Business Overview" : "Owner Dashboard"}</h1>
        <p>Everything happening at your restaurant, at a glance.</p>
      </div>
      <button className="od-refresh" onClick={load} disabled={loading}>
        <FiRefreshCw /> {loading ? 'Refreshing...' : 'Refresh'}
      </button>
    </div>

    {error && <div className="od-error">{error} <button onClick={load}>Retry</button></div>}
    {!data && loading && <div className="od-loading">Loading restaurant overview...</div>}

    {data && <>
      <div className="od-date">
        Today · {new Date(data.date + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      </div>

      <div className="od-stats">
        {!overviewOnly && !staffSession && feature('menu') && data.menu_summary && <>
          <Stat title="Total Menus" value={num(data.menu_summary.menus)} note="All menus" icon={FiBookOpen} link="/Menu" />
          <Stat title="Total Categories" value={num(data.menu_summary.categories)} note="All categories" icon={FiTag} tone="teal" link="/Category" />
          <Stat title="Total Items" value={num(data.menu_summary.items)} note="All menu items" icon={FiBox} tone="purple" link="/Item" />
        </>}
        {sales && <>
          <Stat
            title="Today's Revenue"
            value={currency(sales.revenue)}
            note="Paid orders only"
            icon={FiDollarSign}
            tone="green"
            link={overviewOnly ? null : "/Revenue"}
          />
          <Stat
            title="Total Orders"
            value={num(sales.total_orders)}
            note={num(sales.paid_orders) + ' paid today'}
            icon={FiShoppingBag}
            link={overviewOnly ? null : "/Order"}
          />
        </>}

        {feature('staff') && <>
          <Stat
            title="Staff Present"
            value={num(staff?.present)}
            note={num(staff?.total) + ' active employees'}
            icon={FiUsers}
            tone="teal"
            link={overviewOnly ? null : "/Workforce"}
          />
          <Stat
            title="Leave Requests"
            value={num(staff?.pending_leaves)}
            note={num(staff?.on_approved_leave) + ' on approved leave today'}
            icon={FiCalendar}
            tone="purple"
            link={overviewOnly ? null : "/Workforce"}
          />
        </>}

        {reservations && <Stat
          title="Reservations"
          value={num(reservations.today)}
          note={num(reservations.pending) + ' pending today'}
          icon={FiCalendar}
          link={overviewOnly ? null : "/ReservationList"}
        />}

        {expenses && <Stat
          title="Today's Expenses"
          value={currency(expenses.today)}
          note={num(expenses.entries) + ' entries'}
          icon={FiCreditCard}
          tone="orange"
          link={overviewOnly ? null : "/Expenses"}
        />}
      </div>

      {sales && <div className="od-columns">
        <Panel title="Sales · Last 7 Days" link={!overviewOnly && feature('report') ? '/Revenue' : null}>
          <div className="od-chart">
            {days.map((d) => <div className="od-bar-group" key={d.date} title={d.date + ': ' + currency(d.amount)}>
              <span className="od-bar-value">{d.amount ? currency(d.amount) : '—'}</span>
              <div className="od-bar-track">
                <div
                  className="od-bar"
                  style={{ height: Math.max(d.amount ? 6 : 0, Number(d.amount) / max * 100) + '%' }}
                />
              </div>
              <small>{d.label}</small>
            </div>)}
          </div>
        </Panel>

        <Panel title="Payment & Service Snapshot · Today">
          <div className="od-facts">
            <div><span>Cash collected</span><strong>{currency(sales.cash)}</strong></div>
            <div><span>Non-cash collected</span><strong>{currency(sales.non_cash)}</strong></div>
            <div><span>Cancelled orders</span><strong>{num(sales.cancelled_orders)}</strong></div>
            <div><span>Active tables configured</span><strong>{num(sales.tables)}</strong></div>
            {expenses && <>
              <div><span>Expenses today</span><strong>{currency(expenses.today)}</strong></div>
              <div><span>Sales minus expenses*</span><strong>{currency(expenses.after_expenses)}</strong></div>
            </>}
          </div>
          {expenses && <p className="od-note">*Sales minus today's expenses. Salaries and GST collected are on Accounts.</p>}
        </Panel>
      </div>}

      {!overviewOnly && <div className="od-columns">
        {sales && <Panel title="Latest Orders" link="/Order">
          <div className="od-table-scroll">
            <table className="od-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Table</th>
                  <th>Status</th>
                  <th>Payment</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {sales.recent_orders?.length ? sales.recent_orders.map((o, i) => <tr key={i}>
                  <td><strong>{o.order_id}</strong><small>{dateTime(o.date)}</small></td>
                  <td>{o.table_number || '—'}</td>
                  <td><span className="od-pill">{o.order_status}</span></td>
                  <td>{o.payment_status}</td>
                  <td>{currency(o.final_amount)}</td>
                </tr>) : <tr><td colSpan="5" className="od-empty">No orders today</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>}

        {feature('staff') && <Panel title="Today's Staff Activity" link="/Workforce">
          <div className="od-facts od-staff-summary">
            <div><span>Not checked in</span><strong>{num(staff?.not_checked_in)}</strong></div>
            <div><span>Approved leave today</span><strong>{num(staff?.on_approved_leave)}</strong></div>
          </div>
          <div className="od-table-scroll">
            <table className="od-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Check in</th>
                  <th>Check out</th>
                </tr>
              </thead>
              <tbody>
                {staff?.recent_activity?.length ? staff.recent_activity.map((a, i) => <tr key={i}>
                  <td>{a.employee__name}</td>
                  <td>{time(a.check_in)}</td>
                  <td>{time(a.check_out)}</td>
                </tr>) : <tr><td colSpan="3" className="od-empty">No check-ins recorded today</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>}
      </div>}

      {!overviewOnly && feature('order') && <DashboardAccordion title="Floor & Table Operations" subtitle="Select a floor and table to place or manage orders" expanded={true}>
        <StaffTableDashboard adminMode onOrders={(orderId) => navigate('/Order', { state: { focusedOrderId: orderId } })} />
      </DashboardAccordion>}

      {!overviewOnly && feature('order') && feature('staff') && <DashboardAccordion title="Waiter Tracking" subtitle="Track waiters, tables and orders" expanded={showWaiterTracking} onToggle={() => setShowWaiterTracking(v => !v)}>
        <WaiterTracking />
      </DashboardAccordion>}

      {!sales && !data.menu_summary && <Panel title="Your Restaurant Overview">
        <p className="od-note">
          Order and sales analytics are available with the Delightful plan and above.
          {feature('staff') ? 'Your Staff & Payroll overview is available above.' : 'Manage your subscribed restaurant features from the sidebar.'}
        </p>
      </Panel>}
    </>}
  </div>;
}


/**
 * One Dashboard entry point for Admin and Staff.
 * Staff receives its existing session, permissions and Orders navigation callback.
 * Owner retains the existing OwnerDashboard rendering and accordion behavior.
 */
export default function Dashboard({ mode = 'admin', session = null, allowed = [], features = [], onOrders }) {
  const [expandedSections, setExpandedSections] = useState({ revenue: false, tracking: false });
  const toggleSection = key => setExpandedSections(prev => ({ ...prev, [key]: !prev[key] }));
  if (mode !== 'staff') return <OwnerDashboard />;
  const canOrders = features.includes('order') && (allowed.includes('orders') || allowed.includes('kitchen'));
  return <div className="spDashboardSections">
    {features.includes('order') && (canOrders || allowed.includes('tables')) && <DashboardAccordion title="Floor & Table Operations" subtitle="Select a floor and table to place or manage orders" expanded={true}>
      <StaffTableDashboard session={session} canManageKitchen={canOrders} canEditOrders={canOrders} onOrders={onOrders} />
    </DashboardAccordion>}
    {features.includes('order') && allowed.includes('dashboard_revenue') && <DashboardAccordion title="Revenue & Business Overview" subtitle="Today's revenue, orders and restaurant performance" expanded={expandedSections.revenue} onToggle={() => toggleSection('revenue')}>
      <OwnerDashboard overviewOnly staffSession={session} features={features} />
    </DashboardAccordion>}
    {features.includes('order') && features.includes('staff') && allowed.includes('waiter_tracking') && <DashboardAccordion title="Waiter Tracking" subtitle="Track waiters, tables and orders" expanded={expandedSections.tracking} onToggle={() => toggleSection('tracking')}>
      <WaiterTracking session={session} />
    </DashboardAccordion>}
  </div>;
}

// Legacy admin Home page also uses the exact same table component.
export { StaffTableDashboard };
