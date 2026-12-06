import React, { useEffect, useState } from 'react';
import httpClient from '../../http/http_client';
import { captureAttendanceLocation } from '../../utils/attendanceLocation';
import { formatInDate, IndiaDateInput } from '../../utils/indiaDate';

const api = '/api/v1/workforce/';
const today = () => new Date().toISOString().slice(0, 10);

export default function TeamAttendance() {
  const [people, setPeople] = useState([]);
  const [rows, setRows] = useState([]);
  const [weekOff, setWeekOff] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [day, setDay] = useState(today());
  const [clock, setClock] = useState('09:00');
  const [dayFraction, setDayFraction] = useState('Full');
  const [month, setMonth] = useState(today().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = async () => {
    const [staff, attendance] = await Promise.all([
      httpClient.get(api + 'employees/'),
      httpClient.get(api + 'attendance/', { params: { month } }),
    ]);
    setPeople(staff.data.results || []);
    setRows(attendance.data.results || []);
    setWeekOff(attendance.data.week_off_mode || '');
  };

  useEffect(() => {
    load().catch((err) => setError(err.response?.data?.error || err.userMessage || 'Attendance could not be loaded.'));
  }, [month]);

  const mark = async (action) => {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const location = action === 'in' || action === 'out' ? await captureAttendanceLocation() : {};
      await httpClient.post(api + 'attendance/', {
        employee_id: employeeId,
        date: day,
        time: clock,
        action,
        day_fraction: dayFraction,
        ...location,
      });
      setSuccess('Attendance saved.');
      await load();
    } catch (err) {
      setError(err.response?.data?.error || err.userMessage || 'Attendance was not saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="spPanel">
      <h2>Team Attendance</h2>
      <p>Correct check-in, check-out and paid offs for the team. Each person still checks themselves in from their own Attendance page.</p>
      {error && <div className="spError">{error}</div>}
      {success && <div className="spSuccess">{success}</div>}
      <div className="spGrid">
        <label>Employee
          <select required value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
            <option value="">Select employee</option>
            {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        </label>
        <label>Date<IndiaDateInput value={day} max={today()} onChange={setDay} label="Attendance date" /></label>
        <label>Time<input type="time" value={clock} onChange={(event) => setClock(event.target.value)} /></label>
        <label>Day
          <select value={dayFraction} onChange={(event) => setDayFraction(event.target.value)}>
            <option value="Full">Full day</option>
            <option value="Half">Half day</option>
          </select>
        </label>
      </div>
      <div className="spActions">
        <button type="button" disabled={busy || !employeeId} onClick={() => mark('in')}>Check In</button>
        <button type="button" disabled={busy || !employeeId} onClick={() => mark('out')}>Check Out</button>
        {weekOff === 'flexible' && <button type="button" disabled={busy || !employeeId} onClick={() => mark('off')}>Mark Paid Off</button>}
        {weekOff === 'flexible' && <button type="button" disabled={busy || !employeeId} onClick={() => mark('remove_off')}>Remove Off</button>}
      </div>
      <label>Month<input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
      <div className="spScroll">
        <table>
          <thead><tr><th>Employee</th><th>Date</th><th>In</th><th>Out</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.employee}</td>
                <td>{formatInDate(row.date)}</td>
                <td>{row.check_in || '—'}</td>
                <td>{row.check_out || '—'}</td>
                <td>{row.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
