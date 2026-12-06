import React, { useEffect, useRef, useState } from 'react';
import './indiaDate.css';

export function formatInDate(value) {
  if (!value) return '';
  const raw = String(value).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${parsed.getFullYear()}`;
}

export function formatInDateTime(value) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return formatInDate(value);
  let hour = parsed.getHours();
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  const minute = String(parsed.getMinutes()).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${parsed.getFullYear()} ${String(hour).padStart(2, '0')}:${minute} ${suffix}`;
}

export function isoDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function dateFromIso(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
}

export function parseInDate(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value || '').trim());
  if (!match) return null;
  const [, dd, mm, yyyy] = match;
  const date = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
  if (date.getFullYear() !== Number(yyyy) || date.getMonth() !== Number(mm) - 1 || date.getDate() !== Number(dd)) return null;
  return `${yyyy}-${mm}-${dd}`;
}

export function IndiaDateInput({ value = '', onChange, required = false, disabled = false, id, min, max, label }) {
  const [draft, setDraft] = useState(formatInDate(value));
  const pickerRef = useRef(null);
  useEffect(() => setDraft(formatInDate(value)), [value]);
  const commit = () => {
    const parsed = parseInDate(draft);
    if (!parsed || (min && parsed < min) || (max && parsed > max)) {
      setDraft(formatInDate(value));
      return;
    }
    onChange(parsed);
  };
  return (
    <div className="inDate">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        placeholder="DD/MM/YYYY"
        title="Enter the date as DD/MM/YYYY"
        aria-label={label || 'Date (DD/MM/YYYY)'}
        required={required}
        disabled={disabled}
        value={draft}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          const parsed = parseInDate(next);
          if (parsed && (!min || parsed >= min) && (!max || parsed <= max)) onChange(parsed);
        }}
        onBlur={commit}
      />
      <input
        ref={pickerRef}
        className="inDateNative"
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value || ''}
        min={min || undefined}
        max={max || undefined}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        type="button"
        className="inDateButton"
        disabled={disabled}
        aria-label="Choose date"
        onClick={() => {
          if (pickerRef.current?.showPicker) pickerRef.current.showPicker();
          else pickerRef.current?.focus();
        }}
      >▦</button>
    </div>
  );
}
