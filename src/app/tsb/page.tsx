import { redirect } from 'next/navigation';

// The Stubborn Baker starts with Bank → Tally; more TSB pages will live under /tsb.
export default function Tsb() { redirect('/tsb/bank'); }
