import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CutoffFlow PH',
    short_name: 'CutoffFlow',
    description: 'Plan every 15th/30th cutoff: spending, bills and debts.',
    start_url: '/',
    display: 'standalone',
    background_color: '#fafafa',
    theme_color: '#ffd3e0',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
