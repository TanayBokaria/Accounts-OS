import type { Metadata, Viewport } from 'next';
import './globals.css';
import { currentUser } from '@/lib/auth';
import Nav from './nav';
import LiveUpdate from './live-update';
import { activeAgent, isOnline } from '@/lib/tallyagent';

export const metadata: Metadata = {
  title: 'Accounts OS', description: 'Bokaria Group accounts — billing, receipts and dues',
  appleWebApp: { capable: true, title: 'Accounts OS', statusBarStyle: 'default' },
};
// Phones: fit the screen, colour the browser bar navy, allow content under the notch (padded with safe-area insets).
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#13203b' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const u = await currentUser();
  const agent = u ? await activeAgent().catch(() => null) : null;
  const tally = agent ? { online: isOnline(agent) && agent.tally_up === true, seen: agent.last_seen } : null;
  return (
    <html lang="en">
      <body>
        {u && (
          <header className="top">
            <a className="brand" href="/">Accounts <span>OS</span></a>
            <Nav user={{ name: u.name, role: u.role }} tally={tally} />
          </header>
        )}
        <main>{children}</main>
        {u && <LiveUpdate build={process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || 'dev'} />}
      </body>
    </html>
  );
}
