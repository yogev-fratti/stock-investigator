# stock-investigator (חוקר המניות)

> **A personal learning tool. Not investment advice.** Nothing here tells you to buy, sell or hold anything. The explanations are written by an AI model and can be wrong: always check the linked source.
>
> **כלי אישי ללימוד, לא ייעוץ השקעות.** הכלי לא אומר לקנות, למכור או להחזיק שום דבר, ואינו תחליף לייעוץ המתחשב בנתונים ובצרכים של כל אדם. ההסברים נכתבים על ידי AI ויכולים לטעות: בדקו תמיד במקור המקושר.

You type a ticker and a time range. A few minutes later you get, in plain Hebrew, the story of why the stock moved: was it the company, its sector, the whole market, or a technical move with no news behind it.

I built it because I kept seeing a stock jump or drop and had no idea why. Built with Claude Code.

## עברית בקצרה

מקלידים טיקר (למשל NVDA) ובוחרים טווח: היום, השבוע, החודש, חצי שנה או שנה. החוקר שולף מספרים אמיתיים מ-Yahoo Finance, משווה לסקטור, ל-S&P 500 ולמתחרות, מחפש את החדשות של אותם ימים, ומחזיר תשובה קצרה בעברית מדוברת: של מי הסיפור (החברה, הסקטור, כל השוק או תנועה טכנית), מה בדיוק קרה, ורשימת חדשות עם קישור לכל מקור. כל תיק נשמר בארכיון, ואפשר לשאול שאלות המשך.

## What it does

1. **Real numbers first.** Price move for the range, the sector ETF, SPY and 2-4 competitors, pulled from Yahoo Finance's public chart endpoint. Volume vs. its average, RSI, moving averages and distance from the 52-week high/low are computed in code, so the model never invents a technical number.
2. **Research.** `claude -p` with web search reads the news from those exact dates, including earnings dates and analyst rating changes from Yahoo.
3. **A verdict.** company / sector / macro / technical, plus the exact cause (earnings, analyst, legal, politics, sector read-through and more) and an honest confidence level.
4. **The answer.** A one-line answer, 2-4 key points, what is really behind the move, a short story, news items with links, and what the competitors did.
5. **Journal.** Every case is saved in a local SQLite file. Follow-up questions are answered in the context of the case.
6. **Earnings cards.** Before a report: what to look for in this specific company. After it: how it landed.

If a number can't be fetched, the screen says "נתון לא זמין". It does not guess.

## Requirements

- Node.js 20+
- [Claude Code](https://docs.claude.com/en/docs/claude-code) installed and logged in (`claude` on your PATH). The app calls the CLI exactly as you installed it and never stores your login details. You can also run it with an `ANTHROPIC_API_KEY` in your environment instead. See Anthropic's terms for using Claude Code: https://code.claude.com/docs/en/legal-and-compliance
- macOS or Linux. Runs on `127.0.0.1` only.

## Run it

```bash
git clone https://github.com/yogev-fratti/stock-investigator && cd stock-investigator
npm install
cp .env.example .env.local   # optional: WATCHLIST, CLAUDE_MODEL, CLAUDE_BIN
npm run build && npm start   # http://127.0.0.1:3004
```

Tests: `npm test` (vitest).

## How it works

```
ticker + range
   │
   ├─ lib/yahoo.ts         price moves, intraday, pre/after-market, technicals (Yahoo chart API)
   ├─ lib/fundamentals.ts  earnings dates + analyst actions (Yahoo quoteSummary, cookie + crumb)
   ├─ PEERS_PROMPT         claude -p → sector ETF + competitors
   ├─ lib/yahoo.ts         their moves for the same window
   └─ researchPrompt()     claude -p + WebSearch → verdict, cause, story, news (JSON)
        │
        └─ lib/db.ts       SQLite journal (data/balash.db)
```

Stack: Next.js 15 (App Router), React 19, better-sqlite3, vitest.

## Privacy and data

- Everything runs on your machine. Cases are stored in `data/` (git-ignored).
- The ticker, the measured numbers and your follow-up questions are sent to Claude through your own Claude Code login. Don't type anything personal into follow-ups.
- Market data comes from Yahoo Finance's public endpoints, which have their own terms of use. This project is not affiliated with Yahoo or Anthropic.

## Limits

- An AI explanation of a price move is a hypothesis, not a fact. The confidence tag and the linked sources are there so you can check it.
- Yahoo endpoints are unofficial and can change or rate-limit.
- A full investigation takes one to a few minutes.

## License

MIT. Provided as is, without warranty. See [LICENSE](LICENSE).
