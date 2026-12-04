import React, { useState } from 'react';
import { announcementRequest, announcementEvent, useAnnouncements } from '../../live/announcements';
import '../Expenses/Expenses.css';

const audiences = { all: 'All Staff & Admin', waiters: 'Waiters', kitchen: 'Kitchen Staff', managers: 'Managers' };
const blank = () => ({ recipients: 'all', title: '', message: '', priority: 'normal' });
export default function BulkMessaging() {
  const [tab, setTab] = useState('staff');
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState(null);
  const { history, canManage: allowed, error: feedError } = useAnnouncements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const reset = () => { setForm(blank()); setEditing(null); };
  const change = (key, value) => setForm(prev => ({ ...prev, [key]: value }));
  const submit = async event => {
    event.preventDefault();
    if (busy || !allowed) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      await announcementRequest(false, editing === null ? 'post' : 'patch', editing, form);
      setSuccess(editing === null ? 'Announcement sent.' : 'Announcement updated.');
      reset(); window.dispatchEvent(new Event(announcementEvent));
    } catch (e) { setError(e.response?.data?.error || 'Unable to save announcement. Check your inputs and permissions.'); }
    finally { setBusy(false); }
  };
  const remove = async item => {
    if (busy || !allowed || !window.confirm('Delete this announcement for all recipients?')) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      await announcementRequest(false, 'delete', item.id);
      if (editing === item.id) reset();
      setSuccess('Announcement deleted.'); window.dispatchEvent(new Event(announcementEvent));
    } catch (_) { setError('Unable to delete announcement.'); }
    finally { setBusy(false); }
  };
  return <div className="rs-expenses">
    <div className="rs-expenses-head"><div><h1>Announcements</h1><p>Communicate with your restaurant team.</p></div></div>
    <div className="rs-expenses-register-tabs">
      <button type="button" className={tab === 'customer' ? 'active' : ''} onClick={() => setTab('customer')}>Customer Broadcast</button>
      <button type="button" className={tab === 'staff' ? 'active' : ''} onClick={() => setTab('staff')}>Staff Announcements</button>
    </div>
    {tab === 'customer' ? <section className="rs-expenses-card"><h2>Customer Broadcast</h2><p>Coming soon.</p></section> : <>
      {(error || feedError) && <div className="rs-expenses-error" role="alert">{error || feedError}</div>}
      {success && <div className="rs-expenses-success" role="status">{success}</div>}
      {!allowed ? <section className="rs-expenses-card"><p>Only the restaurant Admin can manage announcements.</p></section> : <>
        <section className="rs-expenses-card"><h2>{editing === null ? 'Send Announcement' : 'Edit Announcement'}</h2>
          <form onSubmit={submit}><div className="rs-expenses-grid">
            <label>Recipients<select value={form.recipients} onChange={e => change('recipients', e.target.value)}>{Object.entries(audiences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label>Priority<select value={form.priority} onChange={e => change('priority', e.target.value)}><option value="normal">Normal</option><option value="urgent">Urgent</option></select></label>
            <label className="rs-expenses-wide">Announcement Title<input required maxLength={150} value={form.title} onChange={e => change('title', e.target.value)} placeholder="Washroom temporarily unavailable" /></label>
            <label className="rs-expenses-wide">Message<textarea required rows={4} maxLength={2000} value={form.message} onChange={e => change('message', e.target.value)} placeholder="Please do not direct customers to the first-floor washroom." /></label>
          </div><div className="rs-expenses-actions"><button disabled={busy} type="submit">{busy ? 'Saving...' : editing === null ? 'Send Announcement' : 'Update Announcement'}</button>{editing !== null && <button type="button" className="rs-expenses-secondary" onClick={reset}>Cancel</button>}</div></form>
        </section>
        <section className="rs-expenses-card"><h2>Announcement History</h2><div className="rs-expenses-scroll"><table><thead><tr><th>Title / Message</th><th>Recipients</th><th>Priority</th><th>Updated</th><th>Actions</th></tr></thead><tbody>
          {history.map(item => <tr key={item.id}><td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', minWidth: 180 }}><strong>{item.title}</strong><div>{item.message}</div><small>{item.sender}</small></td><td>{audiences[item.recipients]}</td><td>{item.priority === 'urgent' ? 'Urgent' : 'Normal'}</td><td>{new Date(item.updated_at).toLocaleString('en-IN')}</td><td><button disabled={busy} type="button" className="rs-expenses-edit" onClick={() => { setEditing(item.id); setForm({ title: item.title, message: item.message, recipients: item.recipients, priority: item.priority }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button><button disabled={busy} type="button" className="rs-expenses-delete" onClick={() => remove(item)}>Delete</button></td></tr>)}
          {!history.length && <tr><td colSpan={5}>No announcements yet.</td></tr>}
        </tbody></table></div></section>
      </>}
    </>}
  </div>;
}
