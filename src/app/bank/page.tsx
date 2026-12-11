import BankView from './view';

export const dynamic = 'force-dynamic';

export default async function Bank({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  return <BankView code="FTG" base="/bank" sp={await searchParams} />;
}
