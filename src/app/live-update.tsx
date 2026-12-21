'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

const EVERY = 10 * 60 * 1000;   // also on returning to the tab

/** True while someone is typing or has an unsaved form open — never reload under them. */
function busy() {
  const a = document.activeElement as HTMLElement | null;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
  return !!document.querySelector('[data-unsaved="true"]');
}

/**
 * Keeps an open tab current without a hard refresh:
 * - every 10 minutes (and when the tab is shown again) it refreshes the figures on the page (keeps whatever is being typed);
 * - when a new version of the app has been deployed, it reloads into it — at once if the person
 *   isn't in the middle of something, otherwise it shows a banner and reloads as soon as they are free.
 */
export default function LiveUpdate({ build }: { build: string }) {
  const router = useRouter();
  const [newer, setNewer] = useState(false);
  const newerRef = useRef(false);

  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const r = await fetch('/api/version', { cache: 'no-store' });
        if (r.ok) {
          const { build: live } = await r.json();
          if (live && live !== build) { newerRef.current = true; setNewer(true); }
        }
      } catch { /* offline: try next time */ }
      if (newerRef.current) { if (!busy()) location.reload(); }
      else if (!busy()) router.refresh();
    };
    const t = setInterval(check, EVERY);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    const onBlur = () => { if (newerRef.current && !busy()) setTimeout(() => !busy() && location.reload(), 1500); };
    document.addEventListener('focusout', onBlur);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); document.removeEventListener('focusout', onBlur); };
  }, [build, router]);

  if (!newer) return null;
  return (
    <div style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 50, background: 'var(--navy)', color: '#fff', padding: '10px 14px', borderRadius: 8, boxShadow: '0 4px 16px rgba(0,0,0,.2)', fontSize: 13 }}>
      A newer version of Accounts OS is ready — it will load when you finish what you&apos;re typing.{' '}
      <button className="btn sm gold" onClick={() => location.reload()}>Load now</button>
    </div>
  );
}
