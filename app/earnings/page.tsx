'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import type { EarningsCard, EarningsStatus } from '@/lib/db';

type CardRow = Omit<EarningsCard, 'prep_json' | 'result_json'>;
interface UpcomingRow { ticker: string; nextEarnings: string | null; daysToEarnings: number | null; }

const STATUS_HE: Record<EarningsStatus, string> = {
  prepping: 'מכין כרטיס...',
  prepped: 'כרטיס מוכן',
  grading: 'בודק את הדוח...',
  graded: 'הדוח נוקד',
  error: 'תקלה',
};

function daysLabel(d: number | null): string {
  if (d === null) return 'תאריך לא ידוע';
  if (d === 0) return 'מדווחת היום';
  if (d === 1) return 'מחר';
  return `בעוד ${d} ימים`;
}

export default function EarningsHome() {
  const router = useRouter();
  const [ticker, setTicker] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [upcoming, setUpcoming] = useState<UpcomingRow[]>([]);
  const [cards, setCards] = useState<CardRow[]>([]);

  useEffect(() => {
    fetch('/api/watchlist').then(r => r.json()).then(j => setWatchlist(j.tickers ?? [])).catch(() => {});
    fetch('/api/earnings/upcoming').then(r => r.json()).then(j => setUpcoming(j.upcoming ?? [])).catch(() => {});
    fetch('/api/earnings').then(r => r.json()).then(j => setCards(Array.isArray(j) ? j : [])).catch(() => {});
  }, []);

  async function open(sym: string) {
    const clean = sym.toUpperCase().trim();
    if (!clean || busy) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/earnings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticker: clean }),
      });
      const json = await res.json();
      if (!res.ok) { setError(json.error ?? 'משהו השתבש, נסה שוב'); setBusy(false); return; }
      router.push(`/earnings/${json.id}`);
    } catch {
      setError('השרת לא מגיב, נסה שוב');
      setBusy(false);
    }
  }

  return (
    <main>
      <section className="hero earnings-hero">
        <div className="hero-copy">
          <span className="eyebrow">EARNINGS DESK // PREP</span>
          <h1>לפני כל דוח,<br />תדע <span className="glow">על מה להסתכל</span>.</h1>
          <p>
            חברה שאתה עוקב אחריה מדווחת תוצאות ואתה לא בטוח מה לחפש? החוקר מכין לך
            <b> כרטיס דיווח</b> ספציפי לחברה: מה יעלה את המניה, מה יפיל אותה,
            אילו מספרים חשובים ומה הקונצנזוס מצפה. אחרי הדוח — לחיצה אחת ומקבל <b>ציון</b>: היה טוב או רע.
          </p>
        </div>
      </section>

      <form className="dossier" onSubmit={(e) => { e.preventDefault(); open(ticker); }}>
        <div className="dossier-head">
          <span className="title">כרטיס דיווח חדש</span>
          <span className="eyebrow">NEW EARNINGS CARD</span>
        </div>
        <div className="dossier-body">
          <div>
            <div className="field-label">
              <label htmlFor="ticker">איזו חברה מדווחת?</label>
              <span className="eyebrow" style={{ letterSpacing: 1.5 }}>TICKER</span>
            </div>
            <div className="ticker-field">
              <span className="caret" aria-hidden="true">›</span>
              <input
                id="ticker"
                className="ticker-input"
                placeholder="GEV / GOOGL / NVDA"
                value={ticker}
                onChange={(e) => setTicker(e.target.value)}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                maxLength={10}
              />
            </div>
          </div>
          {watchlist.length > 0 ? (
            <div className="chips">
              <span className="chips-label">מרשימת המעקב:</span>
              {watchlist.map(h => (
                <button key={h} type="button" className="chip" onClick={() => setTicker(h)}>{h}</button>
              ))}
            </div>
          ) : null}
          <button className="cta" type="submit" disabled={busy || !ticker.trim()}>
            {busy ? 'מכין כרטיס...' : 'הכן כרטיס דיווח'}
          </button>
          {error ? <p className="form-error">{error}</p> : null}
        </div>
      </form>

      {upcoming.length > 0 ? (
        <section className="section">
          <div className="section-head">
            <h2>מרשימת המעקב: מדווחות בקרוב</h2>
            <span className="eyebrow">UPCOMING // WATCHLIST</span>
          </div>
          <div className="upcoming-grid">
            {upcoming.map(u => (
              <button key={u.ticker} className={`upcoming-card${u.daysToEarnings === 0 ? ' today' : ''}`} onClick={() => open(u.ticker)} disabled={busy}>
                <span className="uc-ticker num">{u.ticker}</span>
                <span className="uc-when">{daysLabel(u.daysToEarnings)}</span>
                {u.nextEarnings ? <span className="uc-date num">{u.nextEarnings}</span> : null}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {cards.length > 0 ? (
        <section className="section">
          <div className="section-head">
            <h2>הכרטיסים שלי</h2>
            <span className="eyebrow">MY CARDS</span>
          </div>
          <div className="cards-list">
            {cards.map(c => (
              <Link key={c.id} href={`/earnings/${c.id}`} className={`card-row status-${c.status}`}>
                <span className="cr-ticker num">{c.ticker}</span>
                <span className="cr-status">{STATUS_HE[c.status]}</span>
                {c.earnings_date ? <span className="cr-date num">{c.earnings_date}</span> : <span className="cr-date" />}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
