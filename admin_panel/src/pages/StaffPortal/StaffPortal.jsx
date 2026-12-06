import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { captureAttendanceLocation } from '../../utils/attendanceLocation';
import { formatInDate, IndiaDateInput } from '../../utils/indiaDate';
import { FiClock, FiCalendar, FiCheckCircle, FiClipboard, FiGrid, FiBookOpen, FiBox, FiCreditCard, FiLogOut } from 'react-icons/fi';
import siteConfig, { baseDomain, tenantFromHost } from '../../config/config';
import { useApp } from '../../Context/AppContext';
import { storeFeatures } from '../../plans';
import useRestaurantLoginBackground, { loginBackgroundStyle } from '../Auth/user_interface/containers/useRestaurantLoginBackground';
import './StaffPortal.css';
import './StaffItemsResponsive.css';
import { useStaffOrderLive } from '../../live/orderLive';
import Header from '../../components/Header/Header';
const CashHandover = lazy(() => import('../CashHandover/CashHandover'));
const AdminExpenses = lazy(() => import('../Expenses/Expenses'));
const AdminOrders = lazy(() => import('../Order/user_interface/containers/Order'));
const AdminItems = lazy(() => import('../Item/user_interface/containers/Item'));
const AdminTables = lazy(() => import('../Tables/user_interface/containers/Tables'));
const Notification = lazy(() => import('../Notification/Notification'));
const Announcements = lazy(() => import('../Announcements/Announcements'));
const Dashboard = lazy(() => import('../Dashboard/Dashboard'));
const ReservationList = lazy(() => import('../TableReservation/user_interface/containers/ReservationList'));
const CustomerDetail = lazy(() => import('../CustomerDetail/user_interface/containers/CustomerDetail'));
const ReportsHome = lazy(() => import('../Report/user_interface/containers/ReportsHome'));
const TeamAttendance = lazy(() => import('./TeamAttendance'));


const base = '/api/v1/workforce/';
const client = axios.create({ baseURL: siteConfig.staticBaseURL, timeout: 20000 });
const readSession = () => {
  try { return JSON.parse(sessionStorage.getItem('restroStaffSession') || 'null'); }
  catch { return null; }
};
const getError = e => {
  if (e?.response?.data?.error) return e.response.data.error;
  if (e?.response?.data?.detail) return e.response.data.detail;
  if (e?.code === 'ERR_NETWORK' || e?.message === 'Network Error') {
    return `Cannot reach the API. Confirm Django is running and open this panel as demo.${baseDomain}:3001/admin.`;
  }
  return e?.message || 'Request failed';
};
const isoDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const emptyLeave = () => ({ leave_type: 'Paid', start_date: isoDate(), end_date: isoDate(), reason: '' });
export default function StaffPortal() {
  const navigate = useNavigate();
  const location = useLocation();
  const { tokenRecheck } = useApp();
  const [session, setSession] = useState(readSession);

  const [login, setLogin] = useState({ contact_number: '', password: '' });
  const tenant = tenantFromHost();
  const loginBackgroundUrl = useRestaurantLoginBackground(tenant);
  const [profile, setProfile] = useState(null);
  const features = profile?.features || [];
  const hasMoneyPermission = profile?.employee?.permissions?.includes('expenses') === true;
  const canUseExpenses = hasMoneyPermission && features.includes('expense');
  const canUseCash = canUseExpenses && features.includes('cash_handover') && features.includes('staff');
  useStaffOrderLive(session, Boolean(session?.token && session?.tenant && features.some(f => ['order', 'staff', 'bulk_messaging', 'cash_handover', 'reservation'].includes(f))));
  const [leaves, setLeaves] = useState([]);
  const [leave, setLeave] = useState(emptyLeave);
  const tabForPath = (pathname) => ({
    '/Dashboard': 'Dashboard', '/Order': 'orders', '/Attendance': 'Attendance',
    '/MyLeaves': 'My Leaves', '/MyCash': 'cash', '/Expenses': 'expenses', '/notification': 'notifications'
  })[pathname];
  const pathForTab = (next) => ({
    Dashboard: '/Dashboard', orders: '/Order', Attendance: '/Attendance',
    'My Leaves': '/MyLeaves', cash: '/MyCash', expenses: '/Expenses', notifications: '/notification'
  })[next] || '/StaffPortal';
  const [tab, setTab] = useState(() => tabForPath(location.pathname) || location.state?.staffTab || 'Dashboard');
  useEffect(() => {
    const routeTab = tabForPath(location.pathname);
    if (routeTab) setTab(routeTab);
    else if (location.state?.staffTab) setTab(location.state.staffTab);
  }, [location.pathname, location.state]);
  const changeTab = (next) => {
    setTab(next);
    setError('');
    const path = pathForTab(next);
    navigate(path, { state: path === '/StaffPortal' ? { staffTab: next } : null });
  };
  useEffect(() => {
    if (!session) return;
    const expectedPath = pathForTab(tab);
    if (expectedPath !== '/StaffPortal' && location.pathname === '/StaffPortal') {
      navigate(expectedPath, { replace: true });
    }
  }, [session, tab, location.pathname, navigate]);
  const [focusedOrderId, setFocusedOrderId] = useState(null);
  const [operations, setOperations] = useState([]);
  const [mobileNav, setMobileNav] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  useEffect(() => {
    if (!success) return undefined;
    const timer = window.setTimeout(() => setSuccess(''), 3000);
    return () => window.clearTimeout(timer);
  }, [success]);
  const [busy, setBusy] = useState(false);
  const [kitchenAlerts, setKitchenAlerts] = useState([]);
  const [dismissedAlerts, setDismissedAlerts] = useState([]);
  const request = useCallback((method, path, data) => {
    const auth = readSession();
    if (!auth) return Promise.reject(new Error('Please log in'));
    return client({ method, url: base + path, data, headers: { Authorization: `Bearer ${auth.token}`, 'X-Tenant': auth.tenant } });
  }, []);
  const reload = useCallback(async () => {
    const p = await request('get', 'staff-profile/');
    setProfile(p.data);
    const l = await request('get', 'leaves/');
    setLeaves(l.data.results || []);
  }, [request]);
  useEffect(() => {
    if (!session) return;
    reload().catch(e => setError(getError(e)));
  }, [session, reload]);
  useEffect(() => {
    if (!session) return undefined;
    const refreshProfile = () => {
      if (document.visibilityState === 'hidden') return;
      request('get', 'staff-profile/').then(r => setProfile(r.data)).catch(e => setError(getError(e)));
    };
    window.addEventListener('focus', refreshProfile);
    document.addEventListener('visibilitychange', refreshProfile);
    return () => {
      window.removeEventListener('focus', refreshProfile);
      document.removeEventListener('visibilitychange', refreshProfile);
    };
  }, [session, request]);
  useEffect(() => {
    if (!session || !profile) return;
    if ((tab === 'cash' && !canUseCash) || (tab === 'expenses' && !canUseExpenses)) {
      setTab('Dashboard');
      setError('');
      navigate('/Dashboard', { replace: true });
    }
  }, [session, profile, tab, canUseCash, canUseExpenses, navigate]);
  useEffect(() => {
    if (!session || !profile || ['Dashboard', 'Attendance', 'My Leaves', 'Approvals', 'orders', 'kitchen', 'tables', 'billing', 'history', 'items', 'notifications', 'cash', 'expenses', 'reservations', 'customers', 'reports', 'team-attendance'].includes(tab)) return;
    if (!profile.employee?.permissions?.includes(tab === 'history' ? 'order_history' : tab)) { setOperations([]); return; }
    setOperations([]);
    request('get', `staff-operations/?section=${encodeURIComponent(tab)}`).then(r => setOperations(r.data.results || [])).catch(e => setError(getError(e)));
  }, [tab, profile, request, session]);
  useEffect(() => {
    if (!session || !features.includes('order')) return undefined;
    let active = true;
    const check = async () => {
      try {
        const result = await client.get('/api/v1/workforce/staff-tables/', { headers: { Authorization: `Bearer ${session.token}`, 'X-Tenant': session.tenant } });
        if (active) setKitchenAlerts(result.data.unavailable_items || []);
      } catch (_) { /* Retain last known availability during connection errors. */ }
    };
    check();
    window.addEventListener('restro-availability-updated', check);
    return () => { active = false; window.removeEventListener('restro-availability-updated', check); };
  }, [session, features.includes('order')]);
  const doAction = async (fn, msg) => {
    setBusy(true); setError(''); setSuccess('');
    try { await fn(); setSuccess(msg); await reload(); }
    catch (e) { setError(getError(e)); }
    finally { setBusy(false); }
  };
  const operate = async (row, action, section = tab, itemId = null) => {
    if (!window.confirm(`Proceed with ${action.replace(/_/g, ' ')} for order ${row.order_id}?`)) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      await request('post', 'staff-operations/', { section, action, order_id: row.id, ...(itemId ? { item_id: itemId } : {}) });
      const response = await request('get', `staff-operations/?section=${encodeURIComponent(tab)}`);
      setOperations(response.data.results || []);
      setSuccess('Order updated successfully');
    } catch (e) { setError(getError(e)); }
    finally { setBusy(false); }
  };
  const submitLogin = async e => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      if (!tenant) throw new Error(`Open staff login from your restaurant link, for example demo.${baseDomain}.`);
      const response = await client.post('/api/v1/waiter-login/', { tenant, contact_number: login.contact_number.trim(), password: login.password }, { headers: { 'X-Tenant': tenant } });
      if (!response.data?.token) throw new Error(response.data?.error || 'Invalid mobile number or password');
      const next = { token: response.data.token, tenant };
      localStorage.removeItem('token');
      localStorage.removeItem('refresh_token');
      localStorage.removeItem('userData');
      const info = response.data.tenantInfo || {};
      if (info.tenant_name) {
        localStorage.setItem('tenantInfo', JSON.stringify(info));
        localStorage.setItem('tenantName', info.tenant_name);
      }
      storeFeatures(response.data.features);
      tokenRecheck();
      sessionStorage.setItem('restroStaffSession', JSON.stringify(next));
      setSession(next); setLogin(v => ({ ...v, password: '' }));
      navigate('/Dashboard', { replace: true });
    } catch (e) { setError(getError(e)); }
    finally { setBusy(false); }
  };
  const logout = () => { sessionStorage.removeItem('restroStaffSession'); setSession(null); setProfile(null); setError(''); navigate('/StaffLogin', { replace: true }); };
  if (!session) return <main className="spRoot spLogin" style={loginBackgroundStyle(loginBackgroundUrl)}><form className="spPanel spLoginCard" onSubmit={submitLogin}>
    <span className="spEyebrow">RESTROSCANS · STAFF ACCESS</span><h1>Staff Login</h1><p>Waiter, Chef, Manager & Cashier{tenant ? ` · ${tenant}` : ''}</p>
    {error && <div className="spError">{error}</div>}
    <label>Mobile or email<input required value={login.contact_number} onChange={e => setLogin({ ...login, contact_number: e.target.value })} /></label>
    <label>Password<input required type="password" value={login.password} onChange={e => setLogin({ ...login, password: e.target.value })} /></label>
    <button disabled={busy}>{busy ? 'Signing in...' : 'Login to Staff Dashboard'}</button>
    <a href="/admin/Login">Restaurant Admin Login</a>
  </form></main>;
  const employee = profile?.employee;
  const allowed = employee?.permissions || [];
  const canApprove = Boolean(employee?.can_approve);
  const canAnnounce = Boolean(employee?.can_send_announcements) && features.includes('staff');
  const canCorrectAttendance = Boolean(employee?.can_correct_attendance);
  const canBill = allowed.includes('billing') || allowed.includes('payments');
  const specialAccess = {
    can_bill_service: allowed.includes('billing'),
    can_verify_payments: Boolean(employee?.can_verify_payments),
    can_adjust_complaints: Boolean(employee?.can_adjust_complaints),
  };
  const menu = [
    ['Dashboard', 'Dashboard'],
    ['Attendance', 'Attendance'],
    ['My Leaves', 'My Leaves'],
    ...(canApprove ? [['Approvals', 'Approvals']] : []),
    ...(canAnnounce ? [['Announcements', 'Announcements']] : []),
    ...(canCorrectAttendance ? [['team-attendance', 'Team Attendance']] : []),
    ...(allowed.includes('orders') || allowed.includes('kitchen') ? [['orders', 'Orders']] : []),
    ...(allowed.includes('kitchen') ? [['kitchen', 'Kitchen']] : []),
    ...(allowed.includes('tables') ? [['tables', 'Tables']] : []),
    ...(canBill ? [['billing', 'Billing']] : []),
    ...(allowed.includes('order_history') ? [['history', 'Order History']] : []),
    ...(allowed.includes('reservations') ? [['reservations', 'Reservations']] : []),
    ...(allowed.includes('customers') ? [['customers', 'Customers']] : []),
    ...(allowed.includes('reports') ? [['reports', 'Reports']] : []),
    ...(allowed.includes('items') ? [['items', 'Items']] : []),
    ...(canUseCash ? [['cash', 'My Cash']] : []),
    ...(canUseExpenses ? [['expenses', 'Expenses']] : []),
  ];
  const canOpen = tab === 'cash' ? canUseCash : tab === 'expenses' ? canUseExpenses : tab === 'team-attendance' ? canCorrectAttendance : tab === 'orders' ? (allowed.includes('orders') || allowed.includes('kitchen')) : tab === 'billing' ? canBill : allowed.includes(tab === 'history' ? 'order_history' : tab);
  const attendance = profile?.attendance || {};
  const navGroups = [
    { title: 'MY WORK', items: menu.filter(([key]) => ['Dashboard', 'Attendance', 'My Leaves', 'team-attendance'].includes(key)) },
    { title: 'OPERATIONS', items: menu.filter(([key]) => ['orders', 'kitchen', 'tables', 'billing', 'history', 'items', 'reservations', 'customers', 'reports', 'cash', 'expenses'].includes(key)) },
    { title: 'STAFF', items: menu.filter(([key]) => key === 'Approvals' || key === 'Announcements') }
  ].filter(group => group.items.length);
  const staffItems = menu.map(([key, label]) => ({ key, label }));
  const restaurantName = profile?.restaurant_name || (session?.tenant ? `${session.tenant.charAt(0).toUpperCase()}${session.tenant.slice(1)} Restaurant` : 'Restaurant');
  return <Header staffMode staffFeatures={features} staffRestaurant={restaurantName} staffEmployee={employee} staffItems={staffItems} staffTab={tab}
    onStaffNavigate={changeTab} onStaffLogout={logout}>
    <div className={['Dashboard', 'Attendance', 'My Leaves', 'Approvals', 'Announcements'].includes(tab) ? 'spRoot spSharedContent' : 'spSharedContent'}>
      {kitchenAlerts.filter(x => !dismissedAlerts.includes(x.id)).length > 0 && <div className="spKitchenAlert" role="alert"><strong>Kitchen Stock Alert</strong><span>Unavailable: {kitchenAlerts.filter(x => !dismissedAlerts.includes(x.id)).map(x => x.name).join(', ')}. Please inform customers.</span><button type="button" onClick={() => setDismissedAlerts(kitchenAlerts.map(x => x.id))}>Dismiss</button></div>}
      {error && <div className="spError">{error}</div>}{success && <div className="spSuccess">{success}</div>}
      {!['Dashboard', 'Attendance', 'My Leaves', 'Approvals', 'Announcements', 'notifications', 'team-attendance'].includes(tab) && !canOpen && !['cash', 'expenses'].includes(tab) && <section className="spPanel"><h2>Feature unavailable in this plan</h2><p>This permission was assigned by the admin, but the restaurant subscription does not include this feature. Upgrade the plan to enable access.</p></section>}
      {!['Dashboard', 'Attendance', 'My Leaves', 'Approvals', 'Announcements', 'notifications', 'team-attendance'].includes(tab) && canOpen && (
        <div className="spAdminReuse">
          <Suspense fallback={<section className="spPanel">Loading restaurant page...</section>}>
            {tab === 'cash' && <CashHandover staffMode canIssueCash={Boolean(employee?.can_issue_cash)} />}
            {tab === 'expenses' && <AdminExpenses staffMode canEditExpenses={Boolean(employee?.can_edit_expenses)} />}
            {tab === 'orders' && <AdminOrders staffMode="orders" specialAccess={specialAccess} focusOrderId={focusedOrderId} onFocusConsumed={() => setFocusedOrderId(null)} />}
            {tab === 'tables' && <AdminTables staffMode />}
            {tab === 'items' && <AdminItems staffMode />}
            {tab === 'kitchen' && <AdminOrders staffMode="kitchen" specialAccess={specialAccess} />}
            {tab === 'billing' && <AdminOrders staffMode="billing" specialAccess={specialAccess} />}
            {tab === 'history' && <AdminOrders staffMode="history" specialAccess={specialAccess} />}
            {tab === 'reservations' && <ReservationList />}
            {tab === 'customers' && <CustomerDetail />}
            {tab === 'reports' && <ReportsHome />}
          </Suspense>
        </div>
      )}
      {tab === 'notifications' && <Suspense fallback={<p>Loading...</p>}><Notification staffMode /></Suspense>}
      {tab === 'Dashboard' && <Suspense fallback={<p>Loading dashboard...</p>}>
        <Dashboard mode="staff" session={session} allowed={allowed} features={features} onOrders={(orderId) => { setFocusedOrderId(orderId || null); changeTab('orders'); }} />
      </Suspense>}
      {tab === 'team-attendance' && canCorrectAttendance && <Suspense fallback={<section className="spPanel">Loading attendance...</section>}><TeamAttendance /></Suspense>}
      {tab === 'Attendance' && <section className="spPanel"><h2>Today's Attendance</h2><p>{profile?.today || isoDate()} · Time is recorded by the server</p><div className="spStats"><div><small>Check In</small><strong>{attendance.check_in || 'Not marked'}</strong></div><div><small>Check Out</small><strong>{attendance.check_out || 'Not marked'}</strong></div></div><div className="spActions"><button disabled={busy || !employee || Boolean(attendance.check_in)} onClick={() => doAction(async () => request('post', 'staff-profile/', { action: 'in', ...(await captureAttendanceLocation()) }), 'Checked in successfully')}>Check In</button><button disabled={busy || !employee || !attendance.check_in || Boolean(attendance.check_out)} onClick={() => doAction(async () => request('post', 'staff-profile/', { action: 'out', ...(await captureAttendanceLocation()) }), 'Checked out successfully')}>Check Out</button></div><p className="spHint">Your attendance is recorded automatically using the server time and appears in the main admin attendance list.</p></section>}
      {tab === 'My Leaves' && <section className="spPanel"><h2>Apply for Leave</h2><form onSubmit={e => { e.preventDefault(); doAction(async () => { await request('post', 'leaves/', { ...leave, employee_id: employee.id }); setLeave(emptyLeave()); }, 'Leave request submitted'); }}><div className="spGrid"><label>Leave Type<select value={leave.leave_type} onChange={e => setLeave({ ...leave, leave_type: e.target.value })}><option>Paid</option><option>Casual</option><option>Sick</option><option>Medical</option><option>Unpaid</option></select></label><label>Start Date<IndiaDateInput required value={leave.start_date} onChange={value => setLeave({ ...leave, start_date: value })} label="Leave start date" /></label><label>End Date<IndiaDateInput required value={leave.end_date} min={leave.start_date} onChange={value => setLeave({ ...leave, end_date: value })} label="Leave end date" /></label><label>Reason<input required value={leave.reason} onChange={e => setLeave({ ...leave, reason: e.target.value })} /></label></div><button disabled={busy || !employee}>Submit Leave Request</button></form><h2>My Leave Requests</h2><div className="spScroll"><table><thead><tr><th>Employee</th><th>Dates</th><th>Type</th><th>Reason</th><th>Status</th></tr></thead><tbody>{leaves.filter(x => x.employee_id === employee?.id).map(x => <tr key={x.id}><td>{x.employee}</td><td>{formatInDate(x.start_date)} – {formatInDate(x.end_date)}</td><td>{x.leave_type}</td><td>{x.reason}</td><td>{x.status}</td></tr>)}</tbody></table></div></section>}
      {tab === 'Announcements' && canAnnounce && <Suspense fallback={<section className="spPanel">Loading announcements...</section>}><Announcements staffMode /></Suspense>}
      {tab === 'Approvals' && canApprove && <><section className="spPanel"><h2>Pending Leave Approvals</h2><div className="spScroll"><table><thead><tr><th>Employee</th><th>Dates</th><th>Type</th><th>Reason</th><th>Decision</th></tr></thead><tbody>{leaves.filter(x => x.status === 'Pending' && x.employee_id !== employee.id).map(x => <tr key={x.id}><td>{x.employee}</td><td>{formatInDate(x.start_date)} – {formatInDate(x.end_date)}</td><td>{x.leave_type}</td><td>{x.reason}</td><td><div className="spActions"><button disabled={busy} onClick={() => doAction(() => request('post', `leaves/${x.id}/decision/`, { status: 'Approved' }), 'Leave approved')}>Approve</button><button className="spDanger" disabled={busy} onClick={() => doAction(() => request('post', `leaves/${x.id}/decision/`, { status: 'Rejected' }), 'Leave rejected')}>Reject</button></div></td></tr>)}</tbody></table></div></section></>}
    </div>
  </Header>;
}