import { requireUser } from '@/lib/auth';
import MemberForm from '../member-form';
import { db, must } from '@/lib/db';
import { getEntity } from '@/lib/invoices';

export default async function NewMember() {
  await requireUser(true);
  const e = await getEntity();
  const ledgers = (must(await db().from('acc_tally_ledgers').select('name').eq('entity_id', e.id).not('closing_at', 'is', null).order('name'), 'debtor ledgers') as { name: string }[]).map(l => l.name);
  return (<><h1>New member</h1><p className="sub">Add their billing details. After saving you&apos;ll add what they pay each month.</p><div style={{ maxWidth: 640 }}><MemberForm member={null} canWrite ledgers={ledgers} /></div></>);
}
