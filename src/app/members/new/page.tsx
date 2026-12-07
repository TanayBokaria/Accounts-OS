import { requireUser } from '@/lib/auth';
import MemberForm from '../member-form';

export default async function NewMember() {
  await requireUser(true);
  return (<><h1>New member</h1><p className="sub">Add their billing details. After saving you&apos;ll add what they pay each month.</p><div style={{ maxWidth: 640 }}><MemberForm member={null} canWrite /></div></>);
}
