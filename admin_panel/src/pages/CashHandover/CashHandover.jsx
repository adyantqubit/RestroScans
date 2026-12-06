import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import httpClient from '../../http/http_client';
import { formatInDateTime } from '../../utils/indiaDate';
import config from '../../config/config';
import './CashHandover.css';

const money = n => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const api = (staffMode, method, payload) => {
  const url = '/api/v1/cash-handover/';
  if (!staffMode) return method === 'get' ? httpClient.get(url) : httpClient.post(url, payload);
  const session = JSON.parse(sessionStorage.getItem('restroStaffSession') || 'null');
  if (!session?.token || !session?.tenant) return Promise.reject(new Error('Staff login required'));
  return axios({
    method, baseURL: config.staticBaseURL, url, data: payload,
    headers: { Authorization: `Bearer ${session.token}`, 'X-Tenant': session.tenant }
  });
};
export default function CashHandover({ staffMode = false, canIssueCash = false }) {
  const [data, setData] = useState({ staff: [], handovers: [], expenses: [], categories: [], balance: 0 });
  const [receiver, setReceiver] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    try { const res = await api(staffMode, 'get'); setData(res.data); setError(''); }
    catch (e) { setError(e?.response?.data?.error || e.message); }
  }, [staffMode]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let timer;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { load(); }, 120);
    };
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('restro-cash-handover-updated', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('restro-cash-handover-updated', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [load]);
  const submit = async (action, payload, success) => {
    setBusy(true); setError(''); setMessage('');
    try {
      await api(staffMode, 'post', { action, ...payload }); await load(); setMessage(success); setAmount(''); setNote('');
    } catch (e) { setError(e?.response?.data?.error || e.message || 'Request failed'); }
    finally { setBusy(false); }
  };
  const myId = staffMode ? data.staff.find(s => s.balance !== null)?.id : null;
  const pending = staffMode ? data.handovers.filter(h => h.status === 'Pending' && h.to_id === myId) : [];
  return <div className="cash-page">
    <header className="cash-heading"><h2>{staffMode ? 'My Cash' : 'Cash Handover'}</h2><button type="button" onClick={load}>Refresh</button></header>
    {error && <p className="cash-error" role="alert">{error}</p>}{message && <p className="cash-success">{message}</p>}
    <div className="cash-summary">
      {staffMode ? <div><small>Remaining Amount</small><strong>{money(data.balance)}</strong></div> : <><div><small>Remaining Amount with Staff</small><strong>{money(data.staff.reduce((a, s) => a + Number(s.balance || 0), 0))}</strong></div><div><small>Pending acceptance</small><strong>{data.handovers.filter(h => h.status === 'Pending').length}</strong></div></>}
    </div>
    {pending.length > 0 && <section className="cash-panel"><h3>Pending Cash to Receive</h3>{pending.map(h => <div key={h.id} className="cash-pending"><span>{h.from} → {h.to} · <b>{money(h.amount)}</b></span><div><button disabled={busy} onClick={() => submit('accept', { handover_id: h.id }, 'Cash received')}>Accept</button><button className="cash-muted" disabled={busy} onClick={() => { if (window.confirm('Reject this handover?')) submit('reject', { handover_id: h.id }, 'Handover rejected'); }}>Reject</button></div></div>)}</section>}
    {staffMode && canIssueCash && <section className="cash-panel"><h3>Give Opening Cash</h3>
      <form onSubmit={e => {
        e.preventDefault();
        if (window.confirm(`Give ${money(amount)} as opening cash?`)) submit('give', { receiver_id: receiver, amount, note }, 'Opening cash issued. Waiting for the receiver to accept.');
      }}>
        <div className="cash-form-grid"><label>Receiving Staff<select required value={receiver} onChange={e => setReceiver(e.target.value)}><option value="">Select staff</option>{data.staff.filter(s => s.id !== myId).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Amount (₹)<input required type="number" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} /></label>
          <label>Remarks (optional)<input maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label></div>
        <button disabled={busy}>Give Opening Cash</button>
      </form></section>}
    <section className="cash-panel"><h3>{staffMode ? 'Handover Remaining Cash' : 'Give Cash to Staff'}</h3>
      <form onSubmit={e => {
        e.preventDefault(); const action = staffMode ? 'transfer' : 'give'; const value = staffMode ? data.balance : amount;
        if (window.confirm(`Confirm ${money(value)} handover?`)) submit(action, { receiver_id: receiver, ...(!staffMode ? { amount } : {}), note }, 'Handover created. Waiting for receiver acceptance.');
      }}>
        <div className="cash-form-grid"><label>Receiving Staff<select required value={receiver} onChange={e => setReceiver(e.target.value)}><option value="">Select staff</option>{data.staff.filter(s => !staffMode || s.id !== myId).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          {!staffMode && <label>Amount (₹)<input required type="number" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} /></label>}
          {staffMode && <label>Amount to transfer<input readOnly value={money(data.balance)} /></label>}
          <label>Remarks (optional)<input maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label></div>
        <button disabled={busy || (staffMode && Number(data.balance) <= 0)}>{busy ? 'Saving...' : staffMode ? 'Handover Full Balance' : 'Give Cash'}</button>
      </form></section>
    <section className="cash-panel"><h3>Handover History</h3><div className="cash-table-wrap"><table><thead><tr><th>Date</th><th>From</th><th>To</th><th>Amount</th><th>Expense</th>{!staffMode && <th>Remaining Amount</th>}<th>Status</th></tr></thead><tbody>{data.handovers.map(h => <tr key={h.id}><td>{formatInDateTime(h.created_at)}</td><td>{h.from}</td><td>{h.to}</td><td>{money(h.amount)}</td><td>{money(h.expense_amount)}</td>{!staffMode && <td>{h.status === 'Accepted' && data.staff.some(staff => staff.id === h.to_id && staff.balance != null) ? money(data.staff.find(staff => staff.id === h.to_id).balance) : '—'}</td>}<td>{h.status}</td></tr>)}{!data.handovers.length && <tr><td colSpan={staffMode ? 6 : 7}>No handovers yet</td></tr>}</tbody></table></div></section>
  </div>;
}
