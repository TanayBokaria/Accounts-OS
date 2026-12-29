'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

// One section per business. FTG keeps its original URLs; other businesses live under /<code>.
const SECTIONS: { label: string; links: [string, string][] }[] = [
  { label: 'Find The Gap', links: [['/', 'This month'], ['/invoices', 'Invoices'], ['/dues', 'Dues'], ['/bank', 'Bank'], ['/bills', 'Bills'], ['/members', 'Members']] },
  { label: 'The Stubborn Baker', links: [['/tsb/bank', 'Bank'], ['/tsb/bills', 'Bills']] },
];

/** Desktop: one row of links. Phones: a Menu button that opens a full-screen list. */
export default function Nav({ user, tally }: { user: { name: string; role: string }; tally: { online: boolean; seen: string | null } | null }) {
  const p = usePathname();
  const [open, setOpen] = useState(false);
  const on = (href: string) => (href === '/' ? p === '/' || p.startsWith('/runs') : p.startsWith(href));
  useEffect(() => setOpen(false), [p]);
  useEffect(() => { document.body.classList.toggle('menu-open', open); }, [open]);
  const signOut = <form action="/api/auth/logout" method="post"><button>Sign out</button></form>;
  return (
    <>
      <nav className="desk">
        {SECTIONS.map(s => (
          <span key={s.label} className="navsec">
            <span className="navlabel">{s.label}</span>
            {s.links.map(([href, label]) => <a key={href} href={href} className={on(href) ? 'on' : ''}>{label}</a>)}
          </span>
        ))}
        <a href="/settings" className={on('/settings') ? 'on' : ''} style={{ marginLeft: 'auto' }}>Settings</a>
      </nav>
      <div className="who">{tally && <a href="/settings#tally" className="tallyst" title={tally.seen ? `Tally helper last seen ${new Date(tally.seen).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}` : 'Tally helper has not checked in yet'}><span className={`dot ${tally.online ? 'on' : 'off'}`} aria-hidden />Tally</a>}{user.name} · {user.role}{signOut}</div>

      <button className="menu-btn" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
        {open ? 'Close' : <><span className="bars" aria-hidden />Menu</>}
      </button>
      <div id="menu" className="drawer" hidden={!open}>
        {SECTIONS.map(s => (
          <div key={s.label}>
            <div className="sec">{s.label}</div>
            {s.links.map(([href, label]) => <a key={href} href={href} className={on(href) ? 'on' : ''}>{label}</a>)}
          </div>
        ))}
        <div className="sec">Accounts OS</div>
        <a href="/settings" className={on('/settings') ? 'on' : ''}>Settings</a>
        <div className="me"><span>{user.name}<br /><span className="small">{user.role}</span></span>{signOut}</div>
      </div>
    </>
  );
}
