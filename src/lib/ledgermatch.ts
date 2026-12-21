// Suggest the Tally party ledger for a member from the ledger names read live from Tally. Pure, for tests.

const NOISE = new Set(['pvt', 'private', 'ltd', 'limited', 'llp', 'india', 'the', 'and', 'co', 'company', 'services', 'solutions', 'technologies', 'tech', 'from', 'opc']);
const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const words = (s: string) => s.toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(w => w.length > 1 && !NOISE.has(w) && !/^\d{4}$/.test(w));

/** Best ledger for a member, or null when nothing is a clear match. `sure` = the same name apart from spacing and punctuation. */
export function suggestLedger(name: string, shortName: string | null, ledgers: string[]): { ledger: string; sure: boolean } | null {
  const keys = [name, shortName || ''].filter(Boolean);
  for (const k of keys) {
    const hits = ledgers.filter(l => compact(l) === compact(k));
    if (hits.length === 1) return { ledger: hits[0], sure: true };
  }
  let best: { ledger: string; score: number } | null = null, second = 0;
  for (const l of ledgers) {
    const lw = new Set(words(l));
    if (!lw.size) continue;
    let score = 0;
    for (const k of keys) {
      const kw = new Set(words(k));
      if (!kw.size) continue;
      const common = [...kw].filter(w => lw.has(w)).length;
      score = Math.max(score, common / Math.max(kw.size, lw.size));
    }
    if (!best || score > best.score) { second = best?.score || 0; best = { ledger: l, score }; }
    else if (score > second) second = score;
  }
  return best && best.score >= 0.5 && best.score > second ? { ledger: best.ledger, sure: false } : null;
}
