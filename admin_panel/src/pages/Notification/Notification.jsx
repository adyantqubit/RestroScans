import { useEffect, useState } from 'react';
import { useAnnouncements } from '../../live/announcements';
import { useNavigate } from 'react-router-dom';
import { markNoticesSeen, readNotices } from '../../live/orderLive';

const box = {
  maxWidth: 720,
  margin: '24px auto',
  padding: '0 16px 32px',
  fontFamily: 'var(--font-family)',
};

const row = {
  borderBottom: '1px solid #e6e6e6',
  padding: '12px 0',
  cursor: 'pointer',
};

export default function Notification({ staffMode = false }) {
  const navigate = useNavigate();
  const { rows, error, markSeen } = useAnnouncements();
  useEffect(() => { markSeen(); }, [rows]);
  const [notices, setNotices] = useState([]);

  useEffect(() => {
    if (staffMode) return undefined;
    const refresh = () => setNotices(readNotices());
    markNoticesSeen();
    refresh();
    window.addEventListener("order-notices", refresh);
    return () => window.removeEventListener("order-notices", refresh);
  }, [staffMode]);

  return (
    <div style={box}>
      <h2>Notifications</h2>
      <h3>Staff Announcements</h3>
      {error && <p role="alert">{error}</p>}
      {!rows.length && <p>No announcements.</p>}
      {rows.map(item => <div key={item.id} style={{ ...row, cursor: 'default', overflowWrap: 'anywhere' }}>
        <strong>{item.priority === 'urgent' ? '⚠ ' : ''}{item.title}</strong>
        <p style={{ whiteSpace: 'pre-wrap' }}>{item.message}</p>
        <small>{item.sender} · {new Date(item.updated_at).toLocaleString('en-IN')}{item.updated_at !== item.created_at ? ' · Updated' : ''}</small>
      </div>)}
      {!staffMode && <h3>Order Updates</h3>}
      {!staffMode && notices.length === 0 ? <p>No order updates yet.</p> : null}
      {notices.map((notice) => (
        <div key={notice.id} style={row} onClick={() => navigate('/Dashboard')}>
          <div>{notice.summary || notice.event_type}</div>
          <div style={{ color: '#666', fontSize: 13 }}>
            {notice.order_id} · {notice.order_status}
            {notice.created_at ? ` · ${notice.created_at}` : ''}
          </div>
        </div>
      ))}
    </div>
  );
}
