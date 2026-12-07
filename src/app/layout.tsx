import type { Metadata } from 'next';
import './globals.css';
import { currentUser } from '@/lib/auth';
import Nav from './nav';

export const metadata: Metadata = { title: 'Accounts OS', description: 'Bokaria Group accounts — billing, receipts and dues' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const u = await currentUser();
  return (
    <html lang="en">
      <body>
        {u && (
          <header className="top">
            <a className="brand" href="/">Accounts <span>OS</span></a>
            <Nav />
            <div className="who">
              {u.name} · {u.role}
              <form action="/api/auth/logout" method="post"><button>Sign out</button></form>
            </div>
          </header>
        )}
        <main>{children}</main>
      </body>
    </html>
  );
}
