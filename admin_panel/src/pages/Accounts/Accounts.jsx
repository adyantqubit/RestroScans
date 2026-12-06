import { useCallback, useEffect, useState } from 'react';
import httpClient from '../../http/http_client';
import { formatInDate, IndiaDateInput } from '../../utils/indiaDate';
import '../Expenses/Expenses.css';
import './Accounts.css';

const today = new Date();
const iso = (value) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
const monthStart = iso(new Date(today.getFullYear(), today.getMonth(), 1));
const rupees = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const ACCOUNTS = ['All', 'Money in', 'Direct expense', 'Indirect expense', 'Salary', 'Salary advance'];
const MODES = ['Cash', 'UPI', 'Bank', 'Card', 'Cheque', 'Other'];
const emptyReceipt = () => ({ date: iso(today), source: '', particular: '', amount: '', payment_mode: 'Cash', reference: '' });

export default function Accounts() {
  const [start, setStart] = useState(monthStart);
  const [end, setEnd] = useState(iso(today));
  const [books, setBooks] = useState(null);
  const [error, setError] = useState('');
  const [account, setAccount] = useState('All');
  const [page, setPage] = useState(1);
  const [receiptPage, setReceiptPage] = useState(1);
  useEffect(() => { setPage(1); setReceiptPage(1); }, [start, end]);
  useEffect(() => { setPage(1); }, [account]);
  const [receipt, setReceipt] = useState(emptyReceipt);
  const [receiptError, setReceiptError] = useState('');
  const [savedNote, setSavedNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const response = await httpClient.get('/api/v1/accounts/', { params: { start, end } });
      setBooks(response.data);
    } catch (err) {
      setBooks(null);
      setError(err?.response?.data?.error || 'Accounts could not be loaded.');
    }
  }, [start, end]);

  useEffect(() => { load(); }, [load]);

  const setField = (key, value) => setReceipt((current) => ({ ...current, [key]: value }));

  const saveReceipt = async (event) => {
    event.preventDefault();
    setReceiptError('');
    setSavedNote('');
    setSaving(true);
    try {
      await httpClient.post('/api/v1/accounts/', receipt);
      const savedDate = receipt.date;
      setReceipt(emptyReceipt());
      if (savedDate < start || savedDate > end) {
        setSavedNote(`Saved. Change the dates above to include ${savedDate} to see it in this book.`);
      }
      await load();
    } catch (err) {
      setReceiptError(err?.response?.data?.error || 'Could not save this receipt.');
    } finally {
      setSaving(false);
    }
  };

  const removeReceipt = async (id) => {
    setReceiptError('');
    try {
      await httpClient.delete('/api/v1/accounts/', { params: { id } });
      await load();
    } catch (err) {
      setReceiptError(err?.response?.data?.error || 'Could not remove this receipt.');
    }
  };

  const ledger = account === 'All'
    ? (books?.ledger || [])
    : (books?.ledger || []).filter((row) => row.account === account);

  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(ledger.length / pageSize));
  const currentPage = Math.min(page, pages);
  const receipts = books?.receipts || [];
  const receiptPages = Math.max(1, Math.ceil(receipts.length / pageSize));
  const currentReceiptPage = Math.min(receiptPage, receiptPages);
  const pagination = (count, current, total, changePage) => (
    <div className="rs-expenses-pagination">
      <span>Showing {count ? (current - 1) * pageSize + 1 : 0}–{Math.min(current * pageSize, count)} of {count}</span>
      <div><button type="button" disabled={current <= 1} onClick={() => changePage(current - 1)}>Previous</button><span>Page {current} / {total}</span><button type="button" disabled={current >= total} onClick={() => changePage(current + 1)}>Next</button></div>
    </div>
  );
  return (
    <main className="rs-expenses accounts">
      <header className="rs-expenses-head accountsHeader">
        <span>RESTAURANT OPERATIONS</span>
        <h1>Accounts</h1>
        <p>Money in is what came into the restaurant: settled orders, plus any other receipt you enter here. Profit is that total after GST on the orders, minus expenses and salary actually paid. A table bill is already included from the order, so do not type it again.</p>
      </header>
      <form className="rs-expenses-card accountsForm" onSubmit={saveReceipt}>
        <h2 className="accountsSection">Money in</h2>
        <div className="accountsFields">
          <label>Date<IndiaDateInput required value={receipt.date} max={iso(today)} onChange={(value) => setField('date', value)} label="Receipt date" /></label>
          <label>Came from<input required maxLength="80" list="receipt-sources" placeholder="Reservation, catering, or anything else" value={receipt.source} onChange={(event) => setField('source', event.target.value)} /></label>
          <datalist id="receipt-sources">
            <option value="Reservation" />
            <option value="Catering" />
            <option value="Event" />
          </datalist>
          <label>What it was for<input required maxLength="180" placeholder="Saturday table advance" value={receipt.particular} onChange={(event) => setField('particular', event.target.value)} /></label>
          <label>Amount<input required inputMode="decimal" placeholder="0.00" value={receipt.amount} onChange={(event) => setField('amount', event.target.value)} /></label>
          <label>Received as
            <select value={receipt.payment_mode} onChange={(event) => setField('payment_mode', event.target.value)}>
              {MODES.map((mode) => <option key={mode} value={mode}>{mode === 'Bank' ? 'Bank transfer' : mode}</option>)}
            </select>
          </label>
          <label>{receipt.payment_mode === 'Cheque' ? 'Cheque number' : 'Reference'}
            <input maxLength="120" required={receipt.payment_mode === 'Cheque'} value={receipt.reference} onChange={(event) => setField('reference', event.target.value)} />
          </label>
        </div>
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Add to books'}</button>
        {receiptError && <div className="rs-expenses-error" role="alert">{receiptError}</div>}
        {savedNote && <p className="accountsNote">{savedNote}</p>}
      </form>
      <form className="rs-expenses-card accountsRange" onSubmit={(event) => { event.preventDefault(); load(); }}>
        <label>From<IndiaDateInput value={start} max={end} onChange={setStart} label="From date" /></label>
        <label>To<IndiaDateInput value={end} min={start} onChange={setEnd} label="To date" /></label>
        <button type="submit">Show</button>
      </form>
      {error && <div className="rs-expenses-error" role="alert">{error}</div>}
      {books && (
        <>
          <section className="rs-expenses-card">
            <h2 className="accountsSection">Earnings and profit</h2>
            <div className="rs-expenses-summary-grid accountsTotals">
              {[
                ['Money in', books.sales],
                ['From orders', books.order_sales],
                ['Other receipts', books.other_receipts],
                ['GST collected', books.gst_collected],
                ['Money in after GST', books.net_sales],
                ['Direct expenses', books.direct_expenses],
                ['Gross profit', books.gross_profit],
                ['Indirect expenses', books.indirect_expenses],
                ['Salary paid', books.salaries],
                ['Net profit', books.profit],
              ].map(([label, value]) => (
                <div key={label} className="rs-expenses-summary-tile"><span>{label}</span><strong>{rupees(value)}</strong></div>
              ))}
            </div>

          </section>
          <section className="rs-expenses-card">
            <h2 className="accountsSection">Balances</h2>
            <div className="rs-expenses-scroll">
              <table className="accountsTable">
                <thead><tr><th>Account</th><th>Opening</th><th>Received</th><th>Paid</th><th>Closing</th></tr></thead>
                <tbody>
                  <tr><td>Cash</td><td>{rupees(books.balances.cash.opening)}</td><td>{rupees(books.balances.cash.received)}</td><td>{rupees(books.balances.cash.paid)}</td><td>{rupees(books.balances.cash.closing)}</td></tr>
                  <tr><td>Bank, UPI and card</td><td>{rupees(books.balances.bank.opening)}</td><td>{rupees(books.balances.bank.received)}</td><td>{rupees(books.balances.bank.paid)}</td><td>{rupees(books.balances.bank.closing)}</td></tr>
                  <tr><td>Total funds</td><td>{rupees(books.balances.cash.opening + books.balances.bank.opening)}</td><td>{rupees(books.balances.cash.received + books.balances.bank.received)}</td><td>{rupees(books.balances.cash.paid + books.balances.bank.paid)}</td><td>{rupees(books.balances.total_closing)}</td></tr>
                </tbody>
              </table>
            </div>

          </section>
          {!!books.expense_heads?.length && (
            <section className="rs-expenses-card">
              <h2 className="accountsSection">Expenses by type</h2>
              <div className="rs-expenses-summary-grid accountsTotals">
                {books.expense_heads.map((head) => (
                  <div key={head.name} className="rs-expenses-summary-tile"><span>{head.name}</span><strong>{rupees(head.amount)}</strong></div>
                ))}
              </div>
            </section>
          )}

          {!!books.receipts?.length && (
            <section className="rs-expenses-card">
              <h2 className="accountsSection">Receipts entered</h2>
              <div className="rs-expenses-scroll">
                <table className="accountsTable">
                  <thead><tr><th>Date</th><th>Came from</th><th>What it was for</th><th>Mode</th><th>Amount</th><th></th></tr></thead>
                  <tbody>
                    {receipts.slice((currentReceiptPage - 1) * pageSize, currentReceiptPage * pageSize).map((row) => (
                      <tr key={row.id}>
                        <td>{formatInDate(row.date)}</td>
                        <td>{row.source}</td>
                        <td>{row.particular}{row.reference ? ` · ${row.reference}` : ''}</td>
                        <td>{row.payment_mode === 'Bank' ? 'Bank transfer' : row.payment_mode}</td>
                        <td>{rupees(row.amount)}</td>
                        <td><button type="button" className="rs-expenses-delete" onClick={() => removeReceipt(row.id)}>Remove</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pagination(receipts.length, currentReceiptPage, receiptPages, setReceiptPage)}
            </section>
          )}

          <section className="rs-expenses-card">
            <h2 className="accountsSection">Ledger</h2>
            <label className="accountsFilter">Account
              <select value={account} onChange={(event) => setAccount(event.target.value)}>
                {ACCOUNTS.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
            <div className="rs-expenses-scroll">
              <table className="accountsTable">
                <thead><tr><th>Date</th><th>Particulars</th><th>Account</th><th>Mode</th><th>Debit</th><th>Credit</th><th>Balance</th></tr></thead>
                <tbody>
                  {!ledger.length && <tr><td colSpan="7" className="rs-expenses-empty">No entries found for these filters.</td></tr>}
                  {ledger.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((row, index) => (
                    <tr key={`${row.account}-${row.date}-${row.particular}-${index}`} className={row.account === 'Balance' ? 'accountsBalanceRow' : ''}>
                      <td>{formatInDate(row.date)}</td>
                      <td>{row.particular}</td>
                      <td>{row.account}</td>
                      <td>{row.mode || '—'}</td>
                      <td>{row.debit ? rupees(row.debit) : '—'}</td>
                      <td>{row.credit ? rupees(row.credit) : '—'}</td>
                      <td>{rupees(row.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pagination(ledger.length, currentPage, pages, setPage)}
          </section>
        </>
      )}
    </main>
  );
}
