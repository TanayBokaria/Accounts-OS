'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { newBillAction, readBillAction } from '@/app/actions';

/** Photos are made smaller first: quicker to send, and still easy to read. */
async function prepare(f: File): Promise<{ blob: Blob; mime: string }> {
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) return { blob: f, mime: 'application/pdf' };
  let img: ImageBitmap;
  try { img = await createImageBitmap(f, { imageOrientation: 'from-image' }); }
  catch { throw new Error(/\.(heic|heif)$/i.test(f.name) ? 'this PC can’t open HEIC photos. Save it as JPG, or add it from the phone' : 'use a PDF or a photo (JPG or PNG)'); }
  const k = Math.min(1, 2200 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', .85));
  if (!blob) throw new Error('the photo could not be read');
  return { blob, mime: 'image/jpeg' };
}

export default function AddBills({ code }: { code: string }) {
  const router = useRouter(), input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(''), [errs, setErrs] = useState<string[]>([]);
  const add = async (files: File[]) => {
    const bad: string[] = [];
    for (const [i, f] of files.entries()) {
      setBusy(`Reading ${i + 1} of ${files.length}: ${f.name}`);
      try {
        const { blob, mime } = await prepare(f);
        const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join('');
        const n = await newBillAction(code, { name: f.name, mime, size: blob.size, sha256: sha });
        if (!n.ok) throw new Error(n.error);
        const up = await fetch(n.url, { method: 'PUT', headers: { 'content-type': mime }, body: blob });
        if (!up.ok) throw new Error('the upload did not go through. Remove it below and try again');
        const r = await readBillAction(n.id);
        if (!r.ok) throw new Error(r.error);
      } catch (e) { bad.push(`${f.name}: ${(e as Error).message}`); }
      router.refresh();
    }
    setErrs(bad); setBusy(''); if (input.current) input.current.value = '';
  };
  return (
    <div className="card row" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!busy) add([...e.dataTransfer.files]); }} data-unsaved={String(!!busy)}>
      <input ref={input} type="file" multiple hidden accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e => add([...(e.target.files || [])])} />
      <button className="btn primary" disabled={!!busy} onClick={() => input.current?.click()}>{busy ? 'Working…' : 'Add bills'}</button>
      <span className="small muted">{busy || 'One bill per file. Several files at once are fine.'}</span>
      {errs.length > 0 && <div style={{ flexBasis: '100%' }}>{errs.map((e, i) => <div key={i} className="small" style={{ color: 'var(--bad)' }}>{e}</div>)}</div>}
    </div>);
}
