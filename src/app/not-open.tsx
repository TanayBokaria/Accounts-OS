import { notOpenNote } from '@/lib/tallyagent';

/** Shown while the helper is running but can't reach this business's company in Tally. */
export default async function NotOpen({ company }: { company: string | null | undefined }) {
  const n = await notOpenNote(company || null).catch(() => null);
  if (!n) return null;
  return (
    <div className="note"><b>{n.tally ? `${n.company} is not open in the Tally window Accounts OS can reach.` : 'Tally is not open on the accounts PC.'}</b>
      <div className="small">{n.tally
        ? <>If it is open in a second Tally window, close that window. In the other one press <b>Alt+F3</b> and select {n.company}, so that both companies are in the same window.</>
        : <>Open Tally with {n.company}.</>} Entries you post meanwhile wait, and go by themselves about a minute after it is open.</div></div>);
}
