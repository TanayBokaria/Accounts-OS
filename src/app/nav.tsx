'use client';
import { usePathname } from 'next/navigation';

const LINKS: [string, string][] = [['/', 'This month'], ['/invoices', 'Invoices'], ['/dues', 'Dues'], ['/bank', 'Bank → Tally'], ['/members', 'Members'], ['/settings', 'Settings']];

export default function Nav() {
  const p = usePathname();
  return (
    <nav>
      {LINKS.map(([href, label]) => (
        <a key={href} href={href} className={(href === '/' ? p === '/' || p.startsWith('/runs') : p.startsWith(href)) ? 'on' : ''}>{label}</a>
      ))}
    </nav>
  );
}
