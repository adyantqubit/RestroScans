import React, { useEffect, useState } from 'react';
import httpClient from '../../http/http_client';
import { formatInDateTime } from '../../utils/indiaDate';
import '../Expenses/Expenses.css';

const EMPTY = { restaurant_name: '', bill_note: '', offer_title: '', valid_until: '', festival_name: '', greeting: '', message: '' };

export default function BulkMessaging() {
  const [templates, setTemplates] = useState([]);
  const [kind, setKind] = useState('offer');
  const [slots, setSlots] = useState(EMPTY);
  const [broadcasts, setBroadcasts] = useState([]);
  const [recipients, setRecipients] = useState(0);
  const [recipientList, setRecipientList] = useState(null);
  const [recipientQuery, setRecipientQuery] = useState('');
  const [accountReady, setAccountReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadBroadcasts = () => httpClient.get('/api/v1/customer-broadcast/').then((response) => {
    const data = response.data || {};
    const next = data.templates || [];
    setTemplates(next);
    setBroadcasts(data.results || []);
    setRecipients(data.recipient_count || 0);
    setRecipientList(Array.isArray(data.recipients) ? data.recipients : null);
    setAccountReady(Boolean(data.account_ready));
    setSlots((current) => ({
      ...current,
      restaurant_name: current.restaurant_name || data.restaurant_name || '',
    }));
    setKind((current) => (next.some((item) => item.id === current) ? current : (next[0]?.id || 'offer')));
  }).catch((err) => {
    setBroadcasts([]);
    setRecipientList(null);
    setError(err.response?.data?.error || err.userMessage || 'Customer messages could not be loaded.');
  });

  useEffect(() => { loadBroadcasts(); }, []);

  const selected = templates.find((item) => item.id === kind) || templates[0];
  const visibleRecipients = (recipientList || []).filter((row) => `${row.name} ${row.phone}`.toLowerCase().includes(recipientQuery.trim().toLowerCase()));

  const sendBroadcast = async (event) => {
    event.preventDefault();
    if (busy || !selected) return;
    setBusy(true); setError(''); setSuccess('');
    const payload = {};
    selected.slots.forEach((slot) => { payload[slot.key] = slots[slot.key] || ''; });
    try {
      const response = await httpClient.post('/api/v1/customer-broadcast/', { kind: selected.id, slots: payload });
      const data = response.data;
      setSuccess(`Sent the ${selected.label.toLowerCase()} message to ${data.sent_count} of ${data.recipient_count} customers.${data.failed_count ? ` ${data.failed_count} failed.` : ''}`);
      setSlots((current) => ({ ...EMPTY, restaurant_name: current.restaurant_name }));
      await loadBroadcasts();
    } catch (err) {
      setError(err.response?.data?.error || 'The message was not sent.');
    } finally { setBusy(false); }
  };

  return <div className="rs-expenses">
    <div className="rs-expenses-head">
      <div>
        <span>GUESTS</span>
        <h1>Bulk messaging</h1>
        <p>Choose the occasion, fill the blanks, and send. Messages go from the RestroScans WhatsApp number, using its approved templates.</p>
      </div>
      <div className="rs-expenses-stat"><small>Customers with a mobile number</small><strong>{recipients}</strong></div>
    </div>
    {error && <div className="rs-expenses-error" role="alert">{error}</div>}
    {success && <div className="rs-expenses-success" role="status">{success}</div>}
    {!accountReady && <div className="rs-expenses-error" role="status">The RestroScans WhatsApp account is not connected on this server yet. You can still see the message types. Nothing can be sent until that account is connected.</div>}
    <section className="rs-expenses-card">
      <h2>What do you want to send?</h2>
      <div className="rs-kind-row">
        {templates.map((item) => (
          <button key={item.id} type="button" className={selected?.id === item.id ? 'rs-kind rs-kind-on' : 'rs-kind'} onClick={() => { setKind(item.id); setError(''); setSuccess(''); }}>
            <strong>{item.label}</strong>
            <small>{item.ready ? 'Ready to send' : 'Not connected yet'}</small>
          </button>
        ))}
      </div>
      {selected && <>
        <p>{selected.blurb} This goes to {recipients} saved customer number{recipients === 1 ? '' : 's'}.</p>
        {selected.uses_customer_name && <p>Each customer’s saved name is filled in. A customer without a name is addressed as Guest.</p>}
        {!selected.ready && <p>This template is not on the RestroScans WhatsApp account yet, so the send button stays off.</p>}
        <form onSubmit={sendBroadcast}>
          <div className="rs-expenses-grid">
            {selected.slots.map((slot) => (
              <label key={slot.key} className={slot.limit > 80 ? 'rs-expenses-wide' : ''}>
                {slot.label}
                {slot.limit > 80
                  ? <textarea required rows={4} maxLength={slot.limit} value={slots[slot.key] || ''} placeholder={slot.placeholder} onChange={(event) => setSlots((current) => ({ ...current, [slot.key]: event.target.value }))} />
                  : <input required maxLength={slot.limit} value={slots[slot.key] || ''} placeholder={slot.placeholder} onChange={(event) => setSlots((current) => ({ ...current, [slot.key]: event.target.value }))} />}
              </label>
            ))}
          </div>
          <div className="rs-expenses-actions">
            <button disabled={busy || !selected.ready || !recipients} type="submit">{busy ? 'Sending...' : `Send ${selected.label.toLowerCase()}`}</button>
          </div>
        </form>
      </>}
    </section>
    <section className="rs-expenses-card rs-broadcast-recipients">
      <h2>Customers ({recipients})</h2>
      <p>Preview of saved customer numbers included in the broadcast. Searching this list does not change who receives the message.</p>
      <label className="rs-broadcast-search">Search customers
        <input type="search" value={recipientQuery} onChange={(event) => setRecipientQuery(event.target.value)} placeholder="Name or mobile number" />
      </label>
      <div className="rs-expenses-scroll rs-broadcast-list"><table><thead><tr><th>Customer Name</th><th>Mobile Number</th></tr></thead><tbody>
        {visibleRecipients.map((row) => <tr key={row.phone}><td>{row.name}</td><td>{row.phone}</td></tr>)}
        {!visibleRecipients.length && <tr><td colSpan={2}>{recipientList === null ? 'Customer list unavailable. Refresh after updating the server.' : recipientList.length ? 'No matching customers.' : 'No customers with a valid mobile number.'}</td></tr>}
      </tbody></table></div>
    </section>
    <section className="rs-expenses-card">
      <h2>Sent messages</h2>
      <div className="rs-expenses-scroll"><table><thead><tr><th>When</th><th>Message</th><th>Sent</th><th>Failed</th></tr></thead><tbody>
        {broadcasts.map((row) => <tr key={row.id}><td>{formatInDateTime(row.created_at)}</td><td>{row.message}</td><td>{row.sent_count}/{row.recipient_count}</td><td>{row.failed_count}</td></tr>)}
        {!broadcasts.length && <tr><td colSpan={4}>No customer messages yet.</td></tr>}
      </tbody></table></div>
    </section>
  </div>;
}
