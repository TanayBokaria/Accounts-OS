import type { MetadataRoute } from 'next';

// Lets Dinesh and Tanay "Add to Home Screen" and open Accounts OS like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Accounts OS', short_name: 'Accounts OS', description: 'Bokaria Group accounts — billing, receipts and dues',
    start_url: '/', display: 'standalone', background_color: '#f7f8fa', theme_color: '#13203b',
    icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
  };
}
