import React, { useCallback, useEffect, useMemo, useState } from 'react';
import httpClient from '../../../../http/http_client';
import { hasFeature } from '../../../../plans';
import Screen from '../../../../components/erp/Screen';
import { formatInDate, IndiaDateInput } from '../../../../utils/indiaDate';
import '../style/analytics.css';

const MODULES = [
  { id: 'orders', label: 'Orders', feature: 'order' },
  { id: 'revenue', label: 'Revenue', feature: 'order' },
  { id: 'items', label: 'Items', feature: 'order' },
  { id: 'expenses', label: 'Expenses', feature: 'expense' },
  { id: 'payroll', label: 'Staff & Payroll', feature: 'staff' },
  { id: 'customers', label: 'Customers', feature: 'order' },
  { id: 'reservations', label: 'Reservations', feature: 'reservation' },
];

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const firstDay = () => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth(), 1)); };
const currency = (n) => {
  const value = Number(n || 0);
  const text = Math.abs(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return value < 0 ? `-₹${text}` : `₹${text}`;
};

function chartPoints(days) {
  if (!days?.length) return { unit: 'day', points: [] };
  const point = (slice) => ({
    label: formatInDate(slice[0].date).slice(0, 5),
    full: slice.length === 1 ? formatInDate(slice[0].date) : `${formatInDate(slice[0].date)} – ${formatInDate(slice[slice.length - 1].date)}`,
    sales: slice.reduce((sum, day) => sum + Number(day.sales || 0), 0),
    expenses: slice.reduce((sum, day) => sum + Number(day.expenses || 0), 0),
    bills: slice.reduce((sum, day) => sum + Number(day.bills || 0), 0),
  });
  if (days.length <= 31) return { unit: 'day', points: days.map((day) => point([day])) };
  const points = [];
  for (let index = 0; index < days.length; index += 7) points.push(point(days.slice(index, index + 7)));
  return { unit: 'week', points };
}

function MoneyChart({ summary, showSpent }) {
  const { unit, points } = chartPoints(summary?.days);
  const max = Math.max(1, ...points.map((point) => Math.max(point.sales, showSpent ? point.expenses : 0)));
  const hasMoney = points.some((point) => point.sales || point.expenses);
  return (
    <section className="ra-panel">
      <div className="ra-panel-head">
        <h3>{unit === 'day' ? 'Revenue each day' : 'Revenue each week'}</h3>
        <div className="ra-legend">
          <span><i className="ra-swatch ra-swatch-in" />Revenue</span>
          {showSpent && <span><i className="ra-swatch ra-swatch-out" />Expenses</span>}
        </div>
      </div>
      {hasMoney ? (
        <div className="ra-chart">
          {points.map((point) => (
            <div className="ra-col" key={point.full} title={`${point.full}: Revenue ${currency(point.sales)}${showSpent ? `, Expenses ${currency(point.expenses)}` : ''}`}>
              <div className="ra-col-bars">
                <div className="ra-col-bar ra-col-in" style={{ height: `${Math.max(point.sales ? 4 : 0, (point.sales / max) * 100)}%` }} />
                {showSpent && <div className="ra-col-bar ra-col-out" style={{ height: `${Math.max(point.expenses ? 4 : 0, (point.expenses / max) * 100)}%` }} />}
              </div>
              <small>{point.label}</small>
            </div>
          ))}
        </div>
      ) : <p className="ra-empty">No revenue in these dates.</p>}
    </section>
  );
}

function Bars({ title, empty, rows }) {
  const max = Math.max(1, ...rows.map((row) => row.amount));
  return (
    <section className="ra-panel">
      <h3>{title}</h3>
      {rows.length ? rows.map((row) => (
        <div className="ra-hbar" key={row.name}>
          <span>{row.name}</span>
          <div className="ra-hbar-track"><div style={{ width: `${(row.amount / max) * 100}%` }} /></div>
          <strong>{row.note}</strong>
        </div>
      )) : <p className="ra-empty">{empty}</p>}
    </section>
  );
}

function Picture({ summary, showMoney, showSpent, showStaff, showBookings }) {
  if (!summary) return null;
  const heroes = [
    showMoney && { label: 'Revenue', value: currency(summary.sales), hint: `${summary.paid_orders} paid · average ${currency(summary.average_bill)}` },
    showMoney && { label: 'Orders', value: currency(summary.pending_amount), hint: `${summary.pending_bills} unpaid · ${summary.cancelled_orders} cancelled` },
    showSpent && { label: 'Expenses', value: currency(summary.expenses), hint: 'Recorded in these dates' },
    showStaff && { label: 'Staff & Payroll', value: currency(summary.payroll), hint: 'Salary payments and advances' },
  ].filter(Boolean);
  const netParts = [showMoney && 'Revenue', showSpent && 'Expenses', showStaff && 'Staff & Payroll'].filter(Boolean);
  const facts = [
    showMoney && ['Revenue', `${currency(summary.tax)} tax`],
    showBookings && ['Reservations', `${summary.reservations_confirmed} confirmed of ${summary.reservations}`],
    netParts.length > 1 && [netParts.join(' − '), currency(summary.net)],
  ].filter(Boolean);
  return (
    <>
      <p className="ra-story">
        {summary.orders} {summary.orders === 1 ? 'order' : 'orders'} in these dates.
        {' '}{summary.paid_orders} paid, {summary.pending_bills} unpaid, {summary.cancelled_orders} cancelled.
      </p>
      <div className="ra-heroes">
        {heroes.map((card) => (
          <article key={card.label}>
            <small>{card.label}</small>
            <strong>{card.value}</strong>
            <em>{card.hint}</em>
          </article>
        ))}
      </div>
      <MoneyChart summary={summary} showSpent={showSpent} />
      <div className="ra-split">
        <Bars
          title="Revenue"
          empty="No revenue in these dates."
          rows={(summary.payment_modes || []).map((mode) => ({ name: mode.name || 'Other', amount: mode.amount, note: `${mode.count} · ${currency(mode.amount)}` }))}
        />
        <Bars
          title="Items"
          empty="No items in these dates."
          rows={(summary.top_items || []).slice(0, 5).map((item) => ({ name: item.name, amount: item.amount, note: `${item.quantity} · ${currency(item.amount)}` }))}
        />
      </div>
      {!!facts.length && (
        <div className="ra-facts">
          {facts.map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}
        </div>
      )}
    </>
  );
}

export default function ReportsHome() {
  const available = useMemo(() => MODULES.filter((item) => hasFeature(item.feature) || (item.feature === 'staff' && hasFeature('admin'))), []);
  const [view, setView] = useState('picture');
  const [module, setModule] = useState('all');
  const [start, setStart] = useState(firstDay());
  const [end, setEnd] = useState(today());
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [details, setDetails] = useState('');
  const active = available.find((item) => item.id === module);
  const load = useCallback(async () => {
    if (end < start) { setError('The end date is before the start date.'); return; }
    setLoading(true); setError('');
    try {
      const response = await httpClient.get('/api/v1/reports/analytics/', { params: { module, start, end, search, page } });
      setData(response.data);
    } catch (e) { setError(e.response?.data?.error || e.userMessage || 'The report could not be loaded.'); setData(null); }
    finally { setLoading(false); }
  }, [module, start, end, search, page]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(draft.trim()); setPage(1); setDetails(''); }, 300);
    return () => clearTimeout(timer);
  }, [draft]);
  const openPicture = () => { setView('picture'); setModule('all'); setPage(1); setDetails(''); setDraft(''); setSearch(''); };
  const openList = (id) => { setView('list'); setModule(id); setPage(1); setDetails(''); };
  const quick = (key) => {
    const now = new Date();
    const from = new Date(now);
    if (key === 'week') from.setDate(now.getDate() - 6);
    else if (key === 'month') from.setDate(1);
    else if (key === 'year') from.setMonth(0, 1);
    setStart(iso(from));
    setEnd(iso(now));
    setPage(1);
    setDetails('');
  };
  const exportCSV = async () => {
    if (!data) return;
    const headers = ['Date', 'Module', 'Name', 'Type', 'Amount', 'Reference', 'Details'];
    const all = [];
    let current = 1;
    try {
      while (current <= data.pages) {
        const result = await httpClient.get('/api/v1/reports/analytics/', { params: { module, start, end, search, page: current } });
        if (!result.data.rows?.length) break;
        all.push(...result.data.rows);
        current += 1;
      }
      const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const csv = [headers, ...all.map((row) => [formatInDate(row.date), available.find((item) => item.id === row.module)?.label || row.module, row.name, row.category, row.amount, row.reference, row.detail])].map((row) => row.map(escape).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `RestroScans_${module}_${formatInDate(start).split('/').join('-')}_${formatInDate(end).split('/').join('-')}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError('The file could not be downloaded. Please try again.'); }
  };
  const summary = data?.summary;
  const pageSize = data?.page_size || 25;
  const rows = (data?.rows || []).filter((row) => available.some((item) => item.id === row.module));
  const showMoney = hasFeature('order') || hasFeature('admin');
  const showSpent = hasFeature('expense');
  return (
    <Screen title="Reports">
      <div className="ra-page">
        <section className="ra-card">
          <div className="ra-heading">
            <div>
              <h2>{view === 'picture' ? 'Reports' : (active?.label || 'Reports')}</h2>
              <p>{formatInDate(start)} to {formatInDate(end)}</p>
            </div>
            <div className="ra-heading-actions">
              <button className="ra-quiet" type="button" onClick={view === 'picture' ? () => openList(available[0]?.id || 'orders') : openPicture}>
                {view === 'picture' ? 'View list' : 'Summary'}
              </button>
              <button className="ra-primary" type="button" disabled={!data || loading} onClick={() => window.print()}>Print</button>
              <button className="ra-primary" type="button" disabled={!data || loading} onClick={exportCSV}>Download</button>
            </div>
          </div>
          <div className="ra-quick">
            {[['today', 'Today'], ['week', 'Last 7 days'], ['month', 'This month'], ['year', 'This year']].map(([key, label]) => (
              <button key={key} type="button" onClick={() => quick(key)}>{label}</button>
            ))}
          </div>
          <div className="ra-filters">
            <label>From<IndiaDateInput value={start} max={end || today()} onChange={(value) => { setStart(value); setPage(1); }} label="From date" /></label>
            <label>To<IndiaDateInput value={end} min={start} max={today()} onChange={(value) => { setEnd(value); setPage(1); }} label="To date" /></label>
            {view === 'list' && (
              <label className="ra-search">Search
                <input type="search" value={draft} placeholder="Order, item, customer, expense" onChange={(event) => setDraft(event.target.value)} aria-label="Search entries" />
              </label>
            )}
          </div>
          {view === 'list' && (
            <div className="ra-picks">
              {available.map((item) => (
                <button key={item.id} type="button" className={module === item.id ? 'ra-active' : ''} onClick={() => openList(item.id)}>{item.label}</button>
              ))}
            </div>
          )}
          {error && <div className="ra-error" role="alert">{error}</div>}
          {loading && <p>Loading…</p>}
          {data && !loading && view === 'picture' && (
            <Picture summary={summary} showMoney={showMoney} showSpent={showSpent} showStaff={hasFeature('staff') || hasFeature('admin')} showBookings={hasFeature('reservation')} />
          )}
          {data && !loading && view === 'list' && (
            <>
              <div className="ra-table-title">
                <h3>{data.total} {active?.label || 'Reports'}</h3>
                <span>{data.total ? ((data.page - 1) * pageSize + 1) : 0}–{Math.min(data.page * pageSize, data.total)} of {data.total}</span>
              </div>
              <div className="ra-table-scroll">
                <table className="ra-table">
                  <thead><tr><th>Date</th><th>What</th><th>Type</th><th>Amount</th><th></th></tr></thead>
                  <tbody>
                    {rows.length ? rows.map((row, index) => (
                      <React.Fragment key={`${row.module}-${row.reference}-${index}`}>
                        <tr>
                          <td>{formatInDate(row.date)}</td>
                          <td>{row.name}<small>{row.reference}</small></td>
                          <td>{row.category}</td>
                          <td>{row.module === 'reservations' ? '—' : currency(row.amount)}</td>
                          <td><button className="ra-detail" type="button" onClick={() => setDetails(details === `${page}-${index}` ? '' : `${page}-${index}`)}>{details === `${page}-${index}` ? 'Hide' : 'More'}</button></td>
                        </tr>
                        {details === `${page}-${index}` && <tr><td colSpan="5" className="ra-expanded">{row.detail || 'Nothing more to show.'}</td></tr>}
                      </React.Fragment>
                    )) : <tr><td colSpan="5">Nothing in these dates.</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="ra-pages">
                <span className="ra-page-caption">{pageSize} per page</span>
                <button type="button" disabled={page <= 1} onClick={() => { setPage((value) => value - 1); setDetails(''); }}>Previous</button>
                {Array.from({ length: data.pages }, (_, index) => index + 1).filter((number) => number === 1 || number === data.pages || Math.abs(number - page) <= 2).reduce((list, number) => {
                  if (list.length && number - list[list.length - 1] > 1) list.push(`gap-${number}`);
                  list.push(number);
                  return list;
                }, []).map((number) => (typeof number === 'string'
                  ? <span key={number} className="ra-page-ellipsis">…</span>
                  : <button key={number} type="button" className={page === number ? 'ra-page-current' : ''} aria-current={page === number ? 'page' : undefined} onClick={() => { setPage(number); setDetails(''); }}>{number}</button>))}
                <button type="button" disabled={page >= data.pages} onClick={() => { setPage((value) => value + 1); setDetails(''); }}>Next</button>
              </div>
            </>
          )}
        </section>
      </div>
    </Screen>
  );
}
