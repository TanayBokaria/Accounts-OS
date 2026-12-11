'use client';
import { usePathname } from 'next/navigation';

// One section per business. FTG keeps its original URLs; other businesses live under /<code>.
const SECTIONS: { label: string; links: [string, string][] }[] = [
  { label: 'Find The Gap', links: [['/', 'This month'], ['/invoices', 'Invoices'], ['/dues', 'Dues'], ['/bank', 'Bank → Tally'], ['/members', 'Members']] },
  { label: 'The Stubborn Baker', links: [['/tsb/bank', 'Bank → Tally']] },
];

export default function Nav() {
  const p = usePathname();
  const on = (href: string) => (href === '/' ? p === '/' || p.startsWith('/runs') : p.startsWith(href));
  return (
    <nav>
      {SECTIONS.map(s => (
        <span key={s.label} className="navsec">
          <span className="navlabel">{s.label}</span>
          {s.links.map(([href, label]) => <a key={href} href={href} className={on(href) ? 'on' : ''}>{label}</a>)}
        </span>
      ))}
      <a href="/settings" className={on('/settings') ? 'on' : ''} style={{ marginLeft: 'auto' }}>Settings</a>
    </nav>
  );
}
