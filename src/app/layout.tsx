import type { Metadata } from 'next';
import './globals.css';
import { currentUser } from '@/lib/auth';
import Nav from './nav';
import LiveUpdate from './live-update';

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
        {u && <LiveUpdate build={process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || 'dev'} />}
      </body>
    </html>
  );
}
