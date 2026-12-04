import { createContext, useContext, useEffect, useState } from 'react';
import axios from 'axios';
import API from '../http/http_client';
import config from '../config/config';

export const AnnouncementContext = createContext({ rows: [], history: [], canManage: false, unread: 0, markSeen: () => {}, error: '' });
export const useAnnouncements = () => useContext(AnnouncementContext);
export const announcementEvent = 'restro-announcements-updated';
const endpoint = '/api/v1/staff-announcements/';
export function announcementRequest(staffMode, method = 'get', id = null, data = undefined, manage = false) {
  const url = endpoint + (id == null ? '' : `${id}/`) + (manage ? '?manage=1' : '');
  if (!staffMode) return API({ method, url, data });
  const session = JSON.parse(sessionStorage.getItem('restroStaffSession') || 'null');
  if (!session?.token) return Promise.reject(new Error('Sign in required'));
  return axios({ method, url, data, baseURL: config.staticBaseURL, timeout: 20000,
    headers: { Authorization: `Bearer ${session.token}`, 'X-Tenant': session.tenant } });
}
export function useAnnouncementFeed(staffMode, identityKey, enabled = true) {
  const [rows, setRows] = useState([]);
  const [history, setHistory] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState('');
  const [seen, setSeen] = useState({});
  const key = `restroAnnouncementSeen:${window.location.hostname}:${identityKey}`;
  useEffect(() => {
    setRows([]); setHistory([]); setCanManage(false);
    try { setSeen(JSON.parse(sessionStorage.getItem(key) || '{}')); } catch (_) { setSeen({}); }
    if (!enabled) return undefined;
    let active = true, sequence = 0, timer = null, running = false, pending = false;
    const refresh = async () => {
      if (running) { pending = true; return; }
      running = true;
      const current = ++sequence;
      try {
        const response = await announcementRequest(staffMode, 'get', null, undefined, !staffMode);
        if (active && current === sequence) { setRows(response.data.results || []); setHistory(response.data.history || []); setCanManage(Boolean(response.data.can_manage)); setError(''); }
      } catch (_) { if (active && current === sequence) setError('Unable to refresh announcements.'); }
      finally { running = false; if (active && pending) { pending = false; schedule(); } }
    };
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(refresh, 200); };
    schedule();
    window.addEventListener(announcementEvent, schedule);
    return () => { active = false; window.clearTimeout(timer); window.removeEventListener(announcementEvent, schedule); };
  }, [staffMode, key, enabled]);
  const markSeen = () => {
    const next = Object.fromEntries(rows.map(row => [row.id, row.updated_at]));
    sessionStorage.setItem(key, JSON.stringify(next));
    setSeen(next);
  };
  return { rows, history, canManage, error, markSeen, latestUnread: rows.find(row => seen[row.id] !== row.updated_at), unread: rows.filter(row => seen[row.id] !== row.updated_at).length };
}
