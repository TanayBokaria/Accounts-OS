import { requireUser } from '@/lib/auth';
import { db, must } from '@/lib/db';
import { todayIST } from '@/lib/money';
import OneOff from './one-off';

export const dynamic = 'force-dynamic';

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ member?: string }> }) {
  await requireUser(true);
  const { member } = await searchParams;
  const members = must(await db().from('acc_members').select('id,name,short_name,status').order('name'), 'members') as { id: string; name: string; short_name: string | null; status: string }[];
  return (
    <>
      <h1>One-off invoice</h1>
      <p className="sub">Meeting room, day passes, an extra seat for part of a month — anything outside the monthly run. It starts as a draft and goes through the same approval. For someone new, <a href="/members/new">add them as a member</a> first.</p>
      <OneOff members={members} initialMember={member || ''} today={todayIST()} />
    </>
  );
}
