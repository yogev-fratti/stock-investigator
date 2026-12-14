import { runClaudeWithRetry, parseJsonObject, WEBSEARCH_ARGS } from './claude_cli';
import { appendFollowUp, getExplanation, type FollowUp } from './db';

const FOLLOWUP_PROMPT = `אתה "חוקר המניות" — חוקר פיננסי. סגרת תיק חקירה על תנועת מניה, ועכשיו המשתמש שואל שאלת המשך.
אתה מקבל ב-stdin JSON עם: התיק הסגור (וורדיקט, גורם, סיפור, חדשות עם קישורים, מספרים אמיתיים, ונתוני דוחות/אנליסטים אמיתיים ב-fundamentals) והשאלה.

כללים:
1. ענה כאילו מישהו מסביר לעצמו בקול — עברית מדוברת פשוטה וזורמת ("בעצם", "כלומר", "אז", שאלה-ואז-תשובה, "בשורה התחתונה"), ישר לעניין. לא אנליסט, לא "מילים גבוהות". מונח מקצועי → הסבר פשוט מיד אחריו.
2. **התיק הוא נקודת פתיחה, לא תקרה.** אם השאלה מאתגרת את הסיבה או שואלת "למה דווקא עכשיו/היום", "אתה בטוח שזה הדוח?" — אל תמחזר את מה שכתוב בתיק. חפש מחדש ב-WebSearch/WebFetch וצרף מקור. אם השאלה נענית ישירות מהתיק (מתי הדוח הבא, מה היה המספר) — ענה מהתיק, כולל מ-fundamentals שקיבלת (תאריכי דוחות ופעולות אנליסטים אמיתיים — אל תחפש מחדש מה שכבר יש לך).
3. **חשיבה מסדר שני (read-through):** אם המשתמש שואל "למה עכשיו" או מאתגר את הסיבה — תשאל את עצמך: מי הפסיד כדי שהחברה הזאת תרוויח (או להפך)? מה השתנה השבוע אצל מתחרה, ספק, לקוח, רגולציה, מכס, סנקציה? חדשה על *מישהו אחר* היא לרוב הסיבה האמיתית לתנועה חדה. חפש את זה לפני שאתה עונה.
4. **אסור לתת תשובה עצלה** — "השוק סוף סוף מעריך את היסודות", "סנטימנט חיובי", "עניין מוגבר", "דוח ישן שמתומחר עכשיו" — אלה לא תשובות. אם זה מה שכתבת, לא ענית: חזור ל-WebSearch ותמצא את הטריגר הקונקרטי עם התאריך.
5. אסור להמציא מספרים. מותר לצטט רק מספרים מהתיק, מ-fundamentals, או ממקור שמצאת ואתה מקשר אליו.
6. לא יודע? תגיד ביושר.
7. תשובה קצרה — 2-4 משפטים, לא דו"ח. וסיים תמיד במשפט אחד של "מה זה אומר בפועל" — מה עומד מאחורי זה ולמה זה משנה, לא רק העובדה היבשה (וגם המשפט הזה חייב להיות קונקרטי, לא סיסמה).

החזר JSON בלבד: {"answer": "התשובה המלאה בעברית"}`;

function parseAnswer(raw: string): string {
  const o = parseJsonObject(raw);
  if (typeof o.answer !== 'string' || !o.answer.trim()) throw new Error('no answer in output');
  return o.answer.trim();
}

// Answers a follow-up question on a closed case using the stored evidence as
// context (bar series stripped — it's chart data, not reading material).
export async function askFollowUp(id: number, question: string, runner: typeof runClaudeWithRetry = runClaudeWithRetry): Promise<FollowUp[]> {
  const row = getExplanation(id);
  if (!row || row.status !== 'ready' || !row.summary_json) throw new Error('התיק עוד לא סגור — אין על מה לשאול');
  const s = JSON.parse(row.summary_json);
  const stripBars = (m: { bars?: unknown } | null) => {
    if (!m) return null;
    const { bars: _bars, ...rest } = m;
    return rest;
  };
  const payload = JSON.stringify({
    question,
    case: {
      ticker: row.ticker,
      range: row.range,
      opened_at: row.asked_at,
      verdict: row.verdict,
      investigation: s.investigation,
      // real earnings dates + analyst actions captured at investigation time —
      // so date/analyst follow-ups answer from stored fact, not a fresh search
      fundamentals: s.fundamentals && !s.fundamentals.error ? {
        next_earnings: s.fundamentals.nextEarnings,
        last_earnings: s.fundamentals.lastEarnings,
        days_to_earnings: s.fundamentals.daysToEarnings,
        recent_analyst_actions: s.fundamentals.analystActions,
      } : null,
      intraday: s.intraday ?? null,
      numbers: {
        ticker: stripBars(s.numbers?.ticker ?? null),
        sector: stripBars(s.numbers?.sector ?? null),
        spy: stripBars(s.numbers?.spy ?? null),
        competitors: (s.numbers?.competitors ?? []).map(stripBars),
      },
      previous_follow_ups: row.follow_ups_json ? JSON.parse(row.follow_ups_json) : [],
    },
  });
  const answer = await runner(FOLLOWUP_PROMPT, payload, parseAnswer, WEBSEARCH_ARGS);
  return appendFollowUp(id, question, answer);
}

export { parseAnswer as _parseAnswerForTests };
