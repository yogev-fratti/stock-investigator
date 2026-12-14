'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Explanation, Verdict } from '@/lib/db';
import { VerdictBadge, fmtPct, pctClass, RANGE_HE } from '@/app/components/ui';

export default function JournalPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Explanation[] | null>(null);

  useEffect(() => {
    fetch('/api/explanations', { cache: 'no-store' })
      .then(r => r.json())
      .then(setRows)
      .catch(() => setRows([]));
  }, []);

  async function remove(e: React.MouseEvent, id: number) {
    e.stopPropagation();
    if (!confirm('למחוק את התיק מהארכיון?')) return;
    await fetch(`/api/explanations/${id}`, { method: 'DELETE' });
    setRows(rs => (rs ? rs.filter(r => r.id !== id) : rs));
  }

  return (
    <main>
      <div className="archive-head">
        <span className="eyebrow">ARCHIVE // ALL CASES</span>
        <h1 className="page-title">ארכיון התיקים</h1>
      </div>
      {rows === null ? (
        <p className="empty">טוען...</p>
      ) : rows.length === 0 ? (
        <p className="empty">הארכיון ריק — פתח תיק ראשון בעמוד הבית</p>
      ) : (
        rows.map((r) => (
          <div
            key={r.id}
            className={`journal-row${r.status === 'ready' && r.verdict ? ` rail-${r.verdict}` : ''}`}
            onClick={() => router.push(`/e/${r.id}`)}
          >
            <span className="case-no">#{String(r.id).padStart(3, '0')}</span>
            <span
              className="ticker"
              onClick={(e) => { e.stopPropagation(); router.push(`/journal/${r.ticker}`); }}
              title={`כל התיקים של ${r.ticker}`}
            >
              {r.ticker}
            </span>
            <span className="num" style={{ minWidth: 64 }}>
              <span className={pctClass(r.price_move_pct)}>{r.price_move_pct !== null ? fmtPct(r.price_move_pct) : '—'}</span>
            </span>
            <span style={{ color: 'var(--muted)', fontSize: 14 }}>{RANGE_HE[r.range]}</span>
            {r.status === 'ready' && r.verdict ? (
              <VerdictBadge verdict={r.verdict as Verdict} />
            ) : (
              <span className={`status-pill${r.status === 'error' ? ' err' : ''}`}>
                {r.status === 'error' ? 'נכשל' : 'בחקירה'}
              </span>
            )}
            <span className="when">
              {new Date(r.asked_at.replace(' ', 'T') + 'Z').toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })}
            </span>
            <button className="row-delete" title="מחק תיק" aria-label={`מחק את תיק ${r.ticker}`}
              onClick={(e) => remove(e, r.id)}>✕</button>
          </div>
        ))
      )}
    </main>
  );
}
