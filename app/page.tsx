'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Range } from '@/lib/db';
import { HeroScene } from '@/app/components/detective';

const RANGES: { value: Range; label: string }[] = [
  { value: 'day', label: 'היום' },
  { value: 'week', label: 'השבוע' },
  { value: 'month', label: 'החודש' },
  { value: 'halfyear', label: 'חצי שנה' },
  { value: 'year', label: 'שנה' },
];

export default function Home() {
  const router = useRouter();
  const [ticker, setTicker] = useState('');
  const [range, setRange] = useState<Range>('day');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [watchlist, setWatchlist] = useState<string[]>([]);

  useEffect(() => {
    fetch('/api/watchlist')
      .then(r => r.json())
      .then(j => setWatchlist(j.tickers ?? []))
      .catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/investigate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticker, range }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? 'משהו השתבש, נסה שוב');
        setBusy(false);
        return;
      }
      router.push(`/e/${json.id}`);
    } catch {
      setError('השרת לא מגיב, נסה שוב');
      setBusy(false);
    }
  }

  return (
    <main>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">CASE FILE // OPEN</span>
          <h1>לכל תנועה חדה<br />יש <span className="glow">סיפור</span>.</h1>
          <p>
            מניה קפצה או קרסה ואתה לא מבין למה? החוקר שולף את <b>המספרים האמיתיים</b>,
            עובר על <b>החדשות</b>, בודק מה עשו המתחרות — וסוגר את התיק:
            סיפור של החברה, של הסקטור, של כל השוק — או בכלל תנועה טכנית בלי חדשות.
          </p>
        </div>
        <HeroScene />
      </section>

      <div className="hero-metrics">
        <div className="hero-metric">
          <span className="k">SOURCE</span>
          <span className="v">Yahoo Finance · מספרים אמיתיים</span>
        </div>
        <div className="hero-metric">
          <span className="k">RESEARCH</span>
          <span className="v">חדשות חיות עם קישור</span>
        </div>
        <div className="hero-metric">
          <span className="k">CROSS-CHECK</span>
          <span className="v">סקטור · S&amp;P 500 · מתחרות</span>
        </div>
        <div className="hero-metric">
          <span className="k">VERDICT</span>
          <span className="v">חברה / סקטור / שוק / טכני</span>
        </div>
      </div>

      <form className="dossier" onSubmit={submit}>
        <div className="dossier-head">
          <span className="title">פתיחת תיק חקירה</span>
          <span className="eyebrow">NEW INVESTIGATION</span>
        </div>
        <div className="dossier-body">
          <div>
            <div className="field-label">
              <label htmlFor="ticker">נשוא החקירה</label>
              <span className="eyebrow" style={{ letterSpacing: 1.5 }}>TICKER</span>
            </div>
            <div className="ticker-field">
              <span className="caret" aria-hidden="true">›</span>
              <input
                id="ticker"
                className="ticker-input"
                placeholder="NVDA / TSLA / AMZN"
                value={ticker}
                onChange={(e) => setTicker(e.target.value)}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                maxLength={10}
              />
            </div>
          </div>
          <div>
            <div className="field-label">
              <span>טווח הבדיקה</span>
              <span className="eyebrow" style={{ letterSpacing: 1.5 }}>RANGE</span>
            </div>
            <div className="range-picker" role="radiogroup" aria-label="טווח זמן" style={{ '--n': RANGES.length } as React.CSSProperties}>
              <span
                className="thumb"
                aria-hidden="true"
                style={{ insetInlineStart: `calc(4px + (100% - 8px) / ${RANGES.length} * ${RANGES.findIndex(r => r.value === range)})` }}
              />
              {RANGES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  role="radio"
                  aria-checked={range === r.value}
                  className={`range-btn${range === r.value ? ' on' : ''}`}
                  onClick={() => setRange(r.value)}
                >
                  {r.label}
                </button>
              ))}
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
            {busy ? 'פותח תיק...' : 'פתח תיק חקירה'}
          </button>
          {error ? <p className="form-error">{error}</p> : null}
        </div>
      </form>
    </main>
  );
}
