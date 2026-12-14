import './globals.css';
import type { ReactNode } from 'react';
import { Assistant, Heebo, JetBrains_Mono } from 'next/font/google';
import Link from 'next/link';
import { DetectiveGlyph } from './components/detective';

const body = Assistant({
  subsets: ['hebrew', 'latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-body',
});
const display = Heebo({
  subsets: ['hebrew', 'latin'],
  weight: ['500', '700', '800', '900'],
  variable: '--font-display',
});
const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
});

export const metadata = {
  title: 'חוקר המניות',
  description: 'למה המניה זזה? החוקר בודק.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body className={`${body.variable} ${display.variable} ${mono.variable} ${body.className}`}>
        <div className="topbar-wrap">
          <header className="topbar">
            <Link href="/" className="brand">
              <DetectiveGlyph size={36} />
              <span>
                <span className="brand-name">חוקר המניות</span>
                <span className="brand-sub">STOCK INVESTIGATOR</span>
              </span>
            </Link>
            <span className="live-dot" aria-hidden="true">
              <i /><span className="live-text">ONLINE</span>
            </span>
            <nav>
              <Link href="/" className="navlink">תיק חדש</Link>
              <Link href="/earnings" className="navlink">דיווחים</Link>
              <Link href="/journal" className="navlink">ארכיון</Link>
            </nav>
          </header>
        </div>
        <div className="shell">{children}</div>
        <footer className="legal-foot">
          כלי אישי ללימוד, לא ייעוץ השקעות ולא המלצה לקנות או למכור. ההסברים נכתבים על ידי AI ויכולים לטעות: בדקו תמיד במקור המקושר.
        </footer>
      </body>
    </html>
  );
}
