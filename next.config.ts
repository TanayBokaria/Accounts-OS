import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // pdfkit reads its font metrics from disk; keep it out of the bundle and ship the invoice fonts.
  serverExternalPackages: ['pdfkit'],
  outputFileTracingIncludes: { '/**': ['./fonts/**', './node_modules/pdfkit/js/data/**'] },
  poweredByHeader: false,
  // The Tally helper's scripts are installed with `iex (irm …)`, which needs them served as text.
  async headers() { return [{ source: '/tally-helper/:file*', headers: [{ key: 'Content-Type', value: 'text/plain; charset=utf-8' }, { key: 'Cache-Control', value: 'no-cache' }] }]; },
};

export default nextConfig;
