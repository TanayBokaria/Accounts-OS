import { requireUser } from '@/lib/auth';
import { db, must } from '@/lib/db';
import { getEntity } from '@/lib/invoices';
import Users from './users';
import TallyCard from './tally';
import { tallyStatus } from '@/lib/tallyagent';

export const dynamic = 'force-dynamic';

export default async function Settings({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const entity = await getEntity();
  const [connR, usersR, tally] = await Promise.all([
    db().from('acc_mail_connections').select('email,connected_by,connected_at,scopes').eq('email', entity.sender_email || '').maybeSingle(),
    db().from('acc_app_users').select('email,name,role').order('role'),
    tallyStatus(),
  ]);
  const conn = must(connR, 'mail') as { email: string; connected_by: string; connected_at: string; scopes: string | null } | null;
  const users = must(usersR, 'users') as { email: string; name: string | null; role: string }[];
  return (
    <>
      <h1>Settings</h1>
      {sp.ok && <div className="ok">{entity.sender_email} is connected. Invoices will go out from it.</div>}
      {sp.error && <div className="err">{sp.error}</div>}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Sending mailbox</h2>
        <p>Invoices are emailed from <b>{entity.sender_email}</b>, with {entity.always_cc.join(', ')} always copied. They appear in that mailbox&apos;s Sent folder, exactly as when Dinesh sends them.</p>
        {conn ? <p className="small">Connected by {conn.connected_by} on {new Date(conn.connected_at).toLocaleDateString('en-IN')}. </p> : <p className="err">Not connected yet.</p>}
        {conn && !conn.scopes?.split(' ').includes('https://www.googleapis.com/auth/drive') && <p className="note small">Google Drive is not allowed yet. Press Reconnect to upload member documents from here.</p>}
        {u.role !== 'viewer' && <a className="btn primary" href={`/api/auth/login?kind=gmail&hint=${encodeURIComponent(entity.sender_email || '')}`}>{conn ? 'Reconnect' : 'Connect'} {entity.sender_email}</a>}
        <p className="small muted" style={{ marginTop: 8 }}>Google will ask you to sign in as {entity.sender_email} and allow three things. Tick all of them: &quot;Send email on your behalf&quot; (for invoices), &quot;See your Google Sheets&quot; (to read receipts from the Bank Recd sheet) and &quot;See, edit, create and delete all of your Google Drive files&quot; (for member documents). Google has no smaller choice for Drive. Accounts OS only adds files inside the member details folder, and never deletes any. It cannot read the mailbox.</p>
      </div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Company details on invoices</h2>
        <div className="small">{entity.name} · {entity.address}<br />GSTIN {entity.gstin} · FSSAI {entity.fssai} · {entity.phone}<br />{entity.bank_name} {entity.bank_account} · IFSC {entity.bank_ifsc} · GPay {entity.gpay}<br />Signed for by {entity.signatory} · SAC {entity.sac} · title &quot;{entity.invoice_title}&quot; · place of supply {entity.show_place_of_supply ? 'shown' : 'hidden'}</div>
        <p className="small muted">To change these, ask Tanay (they are on every invoice).</p>
      </div>
      <TallyCard s={tally} isAdmin={u.role === 'admin'} canWrite={u.role !== 'viewer'} />
      <Users users={users} isAdmin={u.role === 'admin'} />
    </>
  );
}
