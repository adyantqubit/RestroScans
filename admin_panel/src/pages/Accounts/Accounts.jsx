import { Fragment, useCallback, useEffect, useState } from 'react';
import httpClient from '../../http/http_client';
import { formatInDate, IndiaDateInput } from '../../utils/indiaDate';
import '../Expenses/Expenses.css';
import './Accounts.css';

const today = new Date();
const iso = (value) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
const monthStart = iso(new Date(today.getFullYear(), today.getMonth(), 1));
const rupees = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const ACCOUNTS = ['General Ledger', 'Customer Ledger', 'Cash Ledger', 'Bank Ledger', 'UPI Ledger', 'Card Ledger', 'Cheque Ledger', 'Expense Ledger', 'Salary Ledger', 'Revenue Ledger', 'Pending Bills'];
const MODES = ['Cash', 'UPI', 'Bank', 'Card', 'Cheque', 'Other'];
const TYPES = { order: 'Order Payment', receipt: 'Other Receipt', expense: 'Expense', salary: 'Salary', advance: 'Salary Advance', pending: 'Pending Bill' };
const typeLabel = row => TYPES[row.kind] || row.account;
const modeKey = value => String(value || '').toLowerCase().replace(/\s+/g, '').replace(/^banktransfer$/, 'bank').replace(/^cash\(assumed\)$/, 'cash');
const emptyReceipt = () => ({ date: iso(today), source: '', particular: '', amount: '', payment_mode: 'Cash', reference: '' });

const SECTION_DETAILS = {
  summary: { title: 'Account Summary', description: 'Money in is what came into the restaurant: settled orders, plus any other receipt you enter here. Profit is that total after GST on the orders, minus expenses and salary actually paid.' },
  ledger: { title: 'Ledger', description: 'View account movements, opening and closing balances, and ledger entries for the selected dates.' },
  moneyIn: { title: 'Other Receipt', description: 'Record additional receipts received by the restaurant. A table bill is already included from the order, so do not type it again.' },
};

export default function Accounts({ section = 'summary' }) {
  const details = SECTION_DETAILS[section] || SECTION_DETAILS.summary;
  const showSummary = section === 'summary';
  const showLedger = section === 'ledger';
  const showMoneyIn = section === 'moneyIn';
  const [start, setStart] = useState(monthStart);
  const [end, setEnd] = useState(iso(today));
  const [books, setBooks] = useState(null);
  const [error, setError] = useState('');
  const [account, setAccount] = useState('General Ledger');
  const [party, setParty] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [receiptPage, setReceiptPage] = useState(1);
  const [mode, setMode] = useState('');
  const [kind, setKind] = useState('');
  const [ledgerSize, setLedgerSize] = useState(10);
  const [expandedRow, setExpandedRow] = useState(null);
  useEffect(() => { setPage(1); setExpandedRow(null); }, [mode, kind, ledgerSize, account, party, search, start, end, section]);
  const quickRange = (period) => {
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const to = new Date(from);
    if (period === 'Yesterday') { from.setDate(from.getDate() - 1); to.setDate(to.getDate() - 1); }
    if (period === 'This Week') from.setDate(from.getDate() - (from.getDay() + 6) % 7);
    if (period === 'This Month') from.setDate(1);
    if (period === 'Last Month') { from.setDate(1); from.setMonth(from.getMonth() - 1); to.setDate(0); }
    setStart(iso(from)); setEnd(iso(to));
  };
  useEffect(() => { setPage(1); setReceiptPage(1); }, [start, end]);
  useEffect(() => { setPage(1); }, [account, party, search]);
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

  useEffect(() => { load(); }, [load, section]);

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
        setSavedNote(`Saved. Change the date filter to include ${savedDate} to see it in this book.`);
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

  const movements = books?.ledger_movements || { opening: [], period: [] };
  const pending = account === 'Pending Bills';
  const partyEnabled = ['Customer Ledger', 'Salary Ledger', 'Pending Bills'].includes(account);
  const matches = (row) => {
    if (mode && modeKey(row.mode) !== modeKey(mode)) return false;
    if (kind && row.kind !== kind) return false;
    switch (account) {
      case 'Customer Ledger': return row.kind === 'order';
      case 'Salary Ledger': return ['salary', 'advance'].includes(row.kind);
      case 'Expense Ledger': return row.kind === 'expense';
      case 'Revenue Ledger': return row.direction === 'in';
      case 'Cash Ledger': return row.mode.toLowerCase().startsWith('cash');
      case 'Bank Ledger': return ['bank', 'bank transfer', 'banktransfer'].includes(row.mode.toLowerCase());
      case 'UPI Ledger': return row.mode.toLowerCase() === 'upi';
      case 'Card Ledger': return row.mode.toLowerCase() === 'card';
      case 'Cheque Ledger': return row.mode.toLowerCase() === 'cheque';
      default: return true;
    }
  };
  const candidates = pending ? (books?.pending_orders || []) : [...movements.opening, ...movements.period].filter(matches);
  const parties = [...new Map(candidates.filter(r => r.party).map(r => [r.party, r.party_label])).entries()];
  const selected = r => !partyEnabled || !party || r.party === party;
  const signed = r => Math.round(r.amount * 100) * (r.direction === 'in' ? 1 : -1);
  const opening = movements.opening.filter(matches).filter(selected).reduce((sum, r) => sum + signed(r), 0);
  let running = opening;
  let debit = 0, credit = 0;
  const rows = movements.period.filter(matches).filter(selected).map(r => {
    const cents = signed(r);
    running += cents;
    if (cents < 0) debit -= cents; else credit += cents;
    return { ...r, debit: cents < 0 ? -cents / 100 : 0, credit: cents > 0 ? cents / 100 : 0, balance: running / 100 };
  });
  const balanceRow = (date, particular, balance) => ({ date, particular, account: 'Balance', mode: '', debit: 0, credit: 0, balance: balance / 100 });
  const pendingRows = (books?.pending_orders || []).filter(selected);
  const ledger = (pending ? pendingRows.map(r => ({ ...r, kind: 'pending', account: r.status, mode: '', debit: 0, credit: 0, balance: r.amount })) : [balanceRow(books?.start, 'Opening balance', opening), ...rows, balanceRow(books?.end, 'Closing balance', running)]).filter(r => !search || [r.particular, r.party_label, r.account, r.mode, typeLabel(r)].some(v => String(v || '').toLowerCase().includes(search.toLowerCase())));
  const exportLedger = () => {
    const cell = value => '"' + String(value ?? '').replace(/^[=+@-]/, m => "'" + m).replace(/"/g, '""') + '"';
    const data = [['Date', 'Particulars', 'Party', 'Transaction Type', 'Account', 'Mode', 'Debit', 'Credit', pending ? 'Pending bill amount' : 'Balance'], ...ledger.map(r => [r.date, r.particular, r.party_label, typeLabel(r), r.account, r.mode, r.debit, r.credit, r.balance])];
    const url = URL.createObjectURL(new Blob(['\uFEFF' + data.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a'); link.href = url; link.download = `${account.toLowerCase().replaceAll(' ', '-')}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(ledger.length / ledgerSize));
  const currentPage = Math.min(page, pages);
  useEffect(() => { setExpandedRow(null); }, [currentPage, books]);
  const receipts = books?.receipts || [];
  const receiptPages = Math.max(1, Math.ceil(receipts.length / pageSize));
  const currentReceiptPage = Math.min(receiptPage, receiptPages);
  const pagination = (count, current, total, changePage, size = pageSize) => (
    <div className="rs-expenses-pagination">
      <span>Showing {count ? (current - 1) * size + 1 : 0}–{Math.min(current * size, count)} of {count}</span>
      <div><button type="button" disabled={current <= 1} onClick={() => changePage(current - 1)}>Previous</button><span>Page {current} / {total}</span><button type="button" disabled={current >= total} onClick={() => changePage(current + 1)}>Next</button></div>
    </div>
  );
  const dateFilter = (
    <>
    <form className="accountsRange" onSubmit={(event) => { event.preventDefault(); load(); }}>
      <label>From<IndiaDateInput value={start} max={end} onChange={setStart} label="From date" /></label>
      <label>To<IndiaDateInput value={end} min={start} onChange={setEnd} label="To date" /></label>
      <button type="submit">Show</button>
    </form>
      {error && <div className="rs-expenses-error" role="alert">{error}</div>}
    </>
  );
  return (
    <main className="rs-expenses accounts">
      <header className="rs-expenses-head accountsHeader">
        <span>RESTAURANT OPERATIONS</span>
        <h1>{details.title}</h1>
        <p>{details.description}</p>
      </header>
      {showMoneyIn && (
        <form className="rs-expenses-card accountsForm" onSubmit={saveReceipt}>
          <h2 className="accountsSection">Add Other Receipt</h2>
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
      )}
      {showSummary && <>
        <section className="rs-expenses-card">
          <h2 className="accountsSection">Earnings and profit</h2>
          {dateFilter}
          {books && <div className="rs-expenses-summary-grid accountsTotals">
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
          </div>}
        </section>
        {books && <section className="rs-expenses-card">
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

        </section>}
        {!!books?.expense_heads?.length && (
          <section className="rs-expenses-card">
            <h2 className="accountsSection">Expenses by type</h2>
            <div className="rs-expenses-summary-grid accountsTotals">
              {books.expense_heads.map((head) => (
                <div key={head.name} className="rs-expenses-summary-tile"><span>{head.name}</span><strong>{rupees(head.amount)}</strong></div>
              ))}
            </div>
          </section>
        )}

      </>}

      {showMoneyIn && (
        <section className="rs-expenses-card">
          <h2 className="accountsSection">Receipts entered</h2>
          {dateFilter}
          {books && <>
            <div className="rs-expenses-scroll">
              <table className="accountsTable">
                <thead><tr><th>Date</th><th>Came from</th><th>What it was for</th><th>Mode</th><th>Amount</th><th></th></tr></thead>
                <tbody>
                  {!receipts.length && <tr><td colSpan="6" className="rs-expenses-empty">No receipts found for these dates.</td></tr>}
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
          </>}
        </section>
      )}

      {showLedger && <section className="rs-expenses-card">
        <div className="accountsLedgerHead"><h2 className="accountsSection">Ledger</h2><button type="button" disabled={!books} onClick={exportLedger}>Export Excel (CSV)</button></div>
        <div className="ledgerQuick">{['Today', 'Yesterday', 'This Week', 'This Month', 'Last Month'].map(period => <button type="button" key={period} onClick={() => quickRange(period)}>{period}</button>)}</div>
        {dateFilter}
        {books && <>
          <div className="accountsFields">
            <label>Ledger Type<select value={account} onChange={event => { setAccount(event.target.value); setParty(''); setSearch(''); setMode(''); setKind(''); }}>{ACCOUNTS.map(name => <option key={name}>{name}</option>)}</select></label>
            {partyEnabled && <label>{account === 'Salary Ledger' ? 'Employee' : 'Customer'}<select value={party} onChange={event => setParty(event.target.value)}><option value="">All</option>{parties.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
            <label>Search<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Order ID, name, phone or type" /></label>
            {!pending && <><label>Payment Mode<select value={mode} onChange={e => setMode(e.target.value)}><option value="">All modes</option>{MODES.map(m => <option key={m}>{m}</option>)}</select></label>
            <label>Transaction Type<select value={kind} onChange={e => setKind(e.target.value)}><option value="">All transactions</option>{Object.entries(TYPES).filter(([key]) => key !== 'pending').map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></>}
            <div className="ledgerReset"><button type="button" onClick={() => { quickRange('This Month'); setAccount('General Ledger'); setParty(''); setSearch(''); setMode(''); setKind(''); }}>Reset Filters</button></div>
          </div>
          <p className="accountsLedgerNote">{pending ? 'Unsettled orders as of the selected end date; not confirmed credit sales or partial-payment balances.' : account === 'Customer Ledger' ? 'Settled customer orders only; balances represent recorded receipts, not customer debt.' : 'Cash-basis movements. Summary and running balances include ledger, party, payment mode and transaction type filters, before text search. Debit means money paid; credit means money received. Salary advances are treated as cash under the existing accounting policy.'}</p>
          <div className="rs-expenses-summary-grid accountsTotals accountsLedgerTotals">{(pending ? [['Pending bill value', pendingRows.reduce((sum, r) => sum + r.amount, 0)]] : [['Opening balance', opening / 100], ['Total debit', debit / 100], ['Total credit', credit / 100], ['Closing balance', running / 100]]).map(([label, value]) => <div key={label} className="rs-expenses-summary-tile"><span>{label}</span><strong className={label === 'Total debit' || (label === 'Closing balance' && value < 0) ? 'ledgerOut' : label === 'Total credit' ? 'ledgerIn' : ''}>{rupees(value)}</strong><small>{({'Opening balance': 'Before selected period', 'Total debit': 'Money paid', 'Total credit': 'Money received', 'Closing balance': 'After selected period', 'Pending bill value': 'Unsettled orders'})[label]}</small></div>)}</div>
          <div className="rs-expenses-scroll">
            <table className="accountsTable">
              <thead><tr><th>Date</th><th>Particulars</th><th>Transaction Type</th><th>Mode</th><th>Debit (Paid)</th><th>Credit (Received)</th><th>{pending ? 'Pending bill amount' : 'Balance'}</th><th>Details</th></tr></thead>
              <tbody>
                {!ledger.length && <tr><td colSpan="8" className="rs-expenses-empty">No entries found for these filters.</td></tr>}
                {ledger.slice((currentPage - 1) * ledgerSize, currentPage * ledgerSize).map((row, index) => {
                  const rowKey = `${currentPage}-${index}-${row.account}-${row.date}-${row.particular}`;
                  const isExpanded = expandedRow === rowKey && row.account !== 'Balance';
                  const detailId = `ledger-detail-${currentPage}-${index}`;
                  return (
                    <Fragment key={rowKey}>
                      <tr className={row.account === 'Balance' ? 'accountsBalanceRow' : isExpanded ? 'ledgerExpandedRow' : ''}>
                        <td>{formatInDate(row.date)}</td>
                        <td>{row.particular}{row.party_label && <small className="accountsLedgerParty">{row.party_label}</small>}</td>
                        <td>{typeLabel(row)}{row.kind === 'expense' || pending ? <small className="accountsLedgerParty">{row.account}</small> : null}</td>
                        <td>{row.mode || '—'}</td>
                        <td className="ledgerOut">{row.debit ? rupees(row.debit) : '—'}</td>
                        <td className="ledgerIn">{row.credit ? rupees(row.credit) : '—'}</td>
                        <td>{rupees(row.balance)}</td>
                        <td>{row.account !== 'Balance' && <button type="button" className="ledgerView" aria-expanded={isExpanded} aria-controls={isExpanded ? detailId : undefined} onClick={() => setExpandedRow(current => current === rowKey ? null : rowKey)}>{isExpanded ? 'Hide' : 'View'}</button>}</td>
                      </tr>
                      {isExpanded && <tr className="ledgerDetailRow">
                        <td colSpan={8}>
                          <div id={detailId} className="ledgerDetail" role="region" aria-label="Transaction details">
                            <div className="accountsLedgerHead"><h3>Transaction Details</h3><button type="button" onClick={() => setExpandedRow(null)}>Close</button></div>
                            <dl>{[['Date', formatInDate(row.date)], ['Particulars', row.particular], ['Transaction Type', typeLabel(row)], ['Account / Status', row.account], ['Customer / Employee / Party', row.party_label], ['Payment Mode', row.mode], ['Money Paid', pending ? null : rupees(row.debit)], ['Money Received', pending ? null : rupees(row.credit)], [pending ? 'Pending Bill Amount' : 'Balance After Entry', rupees(row.balance)]].filter(([, value]) => value != null && value !== '').map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                          </div>
                        </td>
                      </tr>}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="ledgerPageSize"><label>Rows per page <select value={ledgerSize} onChange={e => setLedgerSize(Number(e.target.value))}>{[10,25,50,100].map(n => <option key={n}>{n}</option>)}</select></label></div>
          {pagination(ledger.length, currentPage, pages, setPage, ledgerSize)}
        </>}
      </section>}
    </main>
  );
}
