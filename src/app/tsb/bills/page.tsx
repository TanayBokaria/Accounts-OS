import BillsView from '@/app/bills/view';

export const dynamic = 'force-dynamic';

export default async function TsbBills() { return <BillsView code="TSB" />; }
