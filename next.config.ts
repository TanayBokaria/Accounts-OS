import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // pdfkit reads its font metrics from disk; keep it out of the bundle and ship the invoice fonts.
  serverExternalPackages: ['pdfkit'],
  outputFileTracingIncludes: { '/**': ['./fonts/**', './node_modules/pdfkit/js/data/**'] },
  poweredByHeader: false,
};

export default nextConfig;
