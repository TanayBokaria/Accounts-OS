import BankView from '@/app/bank/view';

export const dynamic = 'force-dynamic';

// The Stubborn Baker — Bank → Tally (its own lines, ledgers and remembered rules).
export default async function TsbBank({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  return <BankView code="TSB" base="/tsb/bank" sp={await searchParams} />;
}
