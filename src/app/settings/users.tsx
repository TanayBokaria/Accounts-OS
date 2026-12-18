'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { addUserAction } from '@/app/actions';

export default function Users({ users, isAdmin }: { users: { email: string; name: string | null; role: string }[]; isAdmin: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ email: '', name: '', role: 'viewer' });
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Who can sign in</h2>
      <table className="t users"><tbody>{users.map(x => <tr key={x.email}><td>{x.email}</td><td>{x.name}</td><td>{x.role}</td></tr>)}</tbody></table>
      {isAdmin && (
        <div className="row" style={{ marginTop: 10 }}>
          <input placeholder="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
          <input placeholder="name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
          <select value={f.role} onChange={e => setF({ ...f, role: e.target.value })}><option value="viewer">viewer</option><option value="accountant">accountant</option><option value="admin">admin</option></select>
          <button className="btn" disabled={busy || !f.email} onClick={() => start(async () => { const r = await addUserAction(f.email, f.name, f.role); setMsg(r.ok ? 'Saved' : r.error); if (r.ok) router.refresh(); })}>Add / change</button>
          <span className="small">{msg}</span>
        </div>
      )}
    </div>
  );
}
