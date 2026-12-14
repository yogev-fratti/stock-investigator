'use client';

import { use, useEffect, useState, type ReactElement } from 'react';
import Link from 'next/link';
import type { EarningsCard, EarningsStatus } from '@/lib/db';
import type { EarningsPrep, EarningsGrade, Grade } from '@/lib/earnings';

interface ApiCard extends EarningsCard { prep: EarningsPrep | null; result: EarningsGrade | null; }

const PREP_STAGES: { key: string; label: string }[] = [
  { key: 'numbers', label: 'שולף נתונים ותאריך דוח מ-Yahoo' },
  { key: 'research', label: 'חוקר את הקונצנזוס ומה חשוב בחברה — החלק הארוך' },
];
const GRADE_STAGES: { key: string; label: string }[] = [
  { key: 'grade-numbers', label: 'מודד את תנועת המניה מאז הדוח' },
  { key: 'grade-research', label: 'קורא מה בפועל דווח ומשווה לצפי — החלק הארוך' },
];

const GRADE_HE: Record<Grade, string> = { good: 'דוח טוב', mixed: 'דוח מעורב', bad: 'דוח חלש' };
const VERDICT_MARK: Record<string, string> = { beat: 'עקף', miss: 'פספס', inline: 'בקו' };
const CONF_HE: Record<string, string> = { high: 'ביטחון גבוה', medium: 'ביטחון בינוני', low: 'ביטחון נמוך' };

// ── inline SVG icons (no emoji — premium finance-terminal look) ──────────────
const ico = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
function IconBull() { return <svg {...ico}><path d="M3 17l6-6 4 4 8-8" /><path d="M17 7h4v4" /></svg>; }
function IconBear() { return <svg {...ico}><path d="M3 7l6 6 4-4 8 8" /><path d="M17 17h4v-4" /></svg>; }
function IconCheck() { return <svg {...ico}><path d="M20 6L9 17l-5-5" /></svg>; }
function IconX() { return <svg {...ico}><path d="M18 6L6 18M6 6l12 12" /></svg>; }
function IconMinus() { return <svg {...ico}><path d="M5 12h14" /></svg>; }
function IconTarget() { return <svg {...ico}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /></svg>; }
const VERDICT_ICON: Record<string, () => ReactElement> = { beat: IconCheck, miss: IconX, inline: IconMinus };
const GRADE_ICON: Record<Grade, () => ReactElement> = { good: IconBull, mixed: IconMinus, bad: IconBear };

function Sources({ items }: { items: EarningsPrep['sources'] }) {
  if (!items || items.length === 0) return null;
  return (
    <section className="section">
      <div className="section-head">
        <h2>מקורות</h2>
        <span className="eyebrow">SOURCES</span>
      </div>
      {items.map((n, i) => (
        <a key={i} className="news-item" href={n.url} target="_blank" rel="noopener noreferrer">
          <div className="title">{n.title}</div>
          <div className="meta"><span>{n.source}</span>{n.date ? <><span>·</span><span>{n.date}</span></> : null}</div>
        </a>
      ))}
    </section>
  );
}

function Progress({ stages, stageKey, label }: { stages: { key: string; label: string }[]; stageKey: string | null; label: string }) {
  const idx = stageKey ? stages.findIndex(s => s.key === stageKey) : -1;
  return (
    <main className="terminal" aria-live="polite">
      <div className="scanbar" />
      <div className="terminal-head">
        <div className="dots"><span /><span /><span /></div>
        <span className="terminal-title">{label}</span>
      </div>
      <div className="terminal-body">
        <p className="terminal-note">המחקר לוקח בדרך כלל 1-3 דקות — החוקר עובר על מקורות אמיתיים, לא ממציא.</p>
        {stages.map((s, i) => {
          const state = i < idx ? 'done' : i === idx ? 'now' : '';
          return (
            <div key={s.key} className={`tline ${state}`}>
              <span className="prompt">{state === 'done' ? '✓' : state === 'now' ? '●' : '·'}</span>
              <span>{s.label}{state === 'now' ? <span className="cursor" /> : null}</span>
            </div>
          );
        })}
      </div>
    </main>
  );
}

function PrepView({ prep }: { prep: EarningsPrep }) {
  return (
    <>
      {prep.background ? (
        <section className="background-panel">
          <span className="bg-eyebrow">הרקע — מה חשוב להבין</span>
          <p>{prep.background}</p>
        </section>
      ) : null}

      {prep.consensus ? (
        <section className="consensus-panel">
          <span className="cp-eyebrow"><IconTarget />מה השוק מצפה</span>
          <p>{prep.consensus}</p>
        </section>
      ) : null}

      <div className="watch-grid">
        {prep.watchBull.length > 0 ? (
          <section className="watch-col bull">
            <header className="watch-head">
              <span className="watch-ico"><IconBull /></span>
              <div>
                <h3>מה יעלה את המניה</h3>
                <span className="watch-sub">BULL SIGNALS</span>
              </div>
            </header>
            <ul>{prep.watchBull.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </section>
        ) : null}
        {prep.watchBear.length > 0 ? (
          <section className="watch-col bear">
            <header className="watch-head">
              <span className="watch-ico"><IconBear /></span>
              <div>
                <h3>מה יפיל את המניה</h3>
                <span className="watch-sub">BEAR SIGNALS</span>
              </div>
            </header>
            <ul>{prep.watchBear.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </section>
        ) : null}
      </div>

      {prep.keyNumbers.length > 0 ? (
        <section className="section">
          <div className="section-head">
            <h2>המספרים לחפש</h2>
            <span className="eyebrow">KEY NUMBERS</span>
          </div>
          <div className="keynum-grid">
            {prep.keyNumbers.map((k, i) => (
              <div key={i} className="keynum">
                <div className="kn-top">
                  <span className="kn-label">{k.label}</span>
                  {k.consensus ? <span className="kn-cons num">{k.consensus}</span> : null}
                </div>
                {k.why ? <p className="kn-why">{k.why}</p> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {prep.guidanceNote ? (
        <div className="cause-line">
          <span className="cause-chip">GUIDANCE</span>
          <span className="cause-detail">{prep.guidanceNote}</span>
        </div>
      ) : null}

      {prep.whatMoves ? (
        <section className="behind accent">
          <div className="behind-head"><span>מה באמת יזיז את המניה</span></div>
          <p>{prep.whatMoves}</p>
        </section>
      ) : null}
    </>
  );
}

function GradeView({ g }: { g: EarningsGrade }) {
  return (
    <>
      {g.headline ? <p className="tldr">{g.headline}</p> : null}

      {g.scorecard.length > 0 ? (
        <section className="section">
          <div className="section-head">
            <h2>איך זה נחת מול הצפי</h2>
            <span className="eyebrow">SCORECARD</span>
          </div>
          <div className="scorecard">
            {g.scorecard.map((r, i) => {
              const Ico = VERDICT_ICON[r.verdict] ?? IconMinus;
              return (
                <div key={i} className={`score-row v-${r.verdict}`}>
                  <span className="sc-metric">{r.metric}</span>
                  <span className="sc-nums">
                    {r.expected ? <span className="sc-exp">צפי <span className="num">{r.expected}</span></span> : null}
                    {r.actual ? <span className="sc-act">בפועל <span className="num">{r.actual}</span></span> : null}
                  </span>
                  <span className={`sc-verdict v-${r.verdict}`}><Ico />{VERDICT_MARK[r.verdict]}</span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {g.guidanceResult ? (
        <div className="cause-line">
          <span className="cause-chip">GUIDANCE</span>
          <span className="cause-detail">{g.guidanceResult}</span>
        </div>
      ) : null}

      {g.stockReaction ? <p className="answer-sub">{g.stockReaction}</p> : null}

      {g.bullBearCheck ? (
        <section className="behind">
          <div className="behind-head"><span>מה מהצ׳קליסט באמת קרה</span></div>
          <p>{g.bullBearCheck}</p>
        </section>
      ) : null}

      {g.whatHappened ? (
        <section className="behind accent">
          <div className="behind-head"><span>מה באמת קרה פה</span></div>
          <p>{g.whatHappened}</p>
        </section>
      ) : null}
    </>
  );
}

export default function EarningsCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [row, setRow] = useState<ApiCard | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stop = false;
    async function poll() {
      try {
        const res = await fetch(`/api/earnings/${id}`, { cache: 'no-store' });
        if (res.status === 404) { setNotFound(true); return; }
        const json: ApiCard = await res.json();
        if (stop) return;
        setRow(json);
        if (json.status === 'prepping' || json.status === 'grading') setTimeout(poll, 2500);
      } catch {
        if (!stop) setTimeout(poll, 4000);
      }
    }
    poll();
    return () => { stop = true; };
  }, [id]);

  async function grade() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/earnings/${id}/grade`, { method: 'POST' });
      if (res.ok) {
        setRow(r => (r ? { ...r, status: 'grading' as EarningsStatus, stage: 'grade-start' } : r));
        // re-arm polling
        const poll = async () => {
          const rr = await fetch(`/api/earnings/${id}`, { cache: 'no-store' });
          const j: ApiCard = await rr.json();
          setRow(j);
          if (j.status === 'grading') setTimeout(poll, 2500);
        };
        setTimeout(poll, 2500);
      }
    } finally {
      setBusy(false);
    }
  }

  async function reprep() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/earnings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticker: row?.ticker, force: true }),
      });
      const json = await res.json();
      if (res.ok) window.location.href = `/earnings/${json.id}`;
    } finally {
      setBusy(false);
    }
  }

  if (notFound) {
    return (
      <main className="error-card">
        <h2>הכרטיס לא נמצא</h2>
        <Link href="/earnings" className="cta">כרטיס חדש</Link>
      </main>
    );
  }

  if (!row || row.status === 'prepping') {
    return <Progress stages={PREP_STAGES} stageKey={row?.stage ?? null} label={`מכין כרטיס דיווח ${row ? `· ${row.ticker}` : ''}`} />;
  }
  if (row.status === 'grading') {
    return <Progress stages={GRADE_STAGES} stageKey={row.stage} label={`בודק את הדוח · ${row.ticker}`} />;
  }

  if (row.status === 'error') {
    return (
      <main className="error-card">
        <h2>ההכנה נעצרה</h2>
        <p>{row.error_message ?? 'תקלה לא ידועה'}</p>
        <div className="error-actions">
          <button className="cta" onClick={reprep} disabled={busy}>{busy ? 'מכין...' : `הכן שוב את ${row.ticker}`}</button>
          <Link href="/earnings" className="navlink">כרטיס חדש</Link>
        </div>
      </main>
    );
  }

  const prep = row.prep;
  const result = row.result;
  const graded = row.status === 'graded' && result;

  return (
    <main>
      <div className="case-head earnings-head">
        <div className="case-id-block">
          <span className="eyebrow">EARNINGS CARD // {graded ? 'GRADED' : 'READY'}</span>
          <h1>{row.ticker}</h1>
          {prep?.companyHe ? <p className="company-line">{prep.companyHe}</p> : null}
        </div>
        <div className="earnings-when">
          {row.earnings_date ? <span className="ew-date num">{row.earnings_date}</span> : null}
          {prep?.whenHe ? <span className="ew-label">{prep.whenHe}</span> : null}
        </div>
        {graded ? (() => { const GI = GRADE_ICON[result.grade]; return (
          <span className={`grade-badge grade-${result.grade}`}>
            <span className="gb-ico"><GI /></span>
            <span className="gb-text">
              <span className="gb-label">{GRADE_HE[result.grade]}</span>
              <span className="gb-en">{result.grade.toUpperCase()}</span>
            </span>
          </span>
        ); })() : null}
      </div>

      {graded ? (
        <>
          <GradeView g={result} />
          <Sources items={result.sources} />
          {prep ? (
            <details className="report-expand">
              <summary>
                <span>הכרטיס שהוכן לפני הדוח</span>
                <span className="expand-hint">מה חיפשנו · 🟢 / 🔴 · מספרים</span>
              </summary>
              <PrepView prep={prep} />
            </details>
          ) : null}
        </>
      ) : prep ? (
        <>
          <PrepView prep={prep} />
          <div className="grade-cta-block">
            <p>הדוח כבר יצא?</p>
            <button className="cta" onClick={grade} disabled={busy}>
              {busy ? 'בודק...' : 'בדוק אם הדוח היה טוב'}
            </button>
          </div>
          <Sources items={prep.sources} />
        </>
      ) : null}

      <p className="answer-sub">
        {prep?.confidence ? <>{CONF_HE[prep.confidence]} · </> : null}
        <Link href="/earnings" className="navlink" style={{ display: 'inline' }}>לכל הכרטיסים</Link>
      </p>
    </main>
  );
}
