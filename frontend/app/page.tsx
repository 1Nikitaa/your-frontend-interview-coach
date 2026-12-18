import { App } from '@/components/app/app';

// Cloudflare Turnstile site key. It is public by design (it is embedded in the page);
// the matching secret stays server-side in TURNSTILE_SECRET.
// Rendered per request so hosts that inject env vars at runtime still work.
export const dynamic = 'force-dynamic';

const turnstileSiteKey = process.env.TURNSTILE_SITE_KEY ?? '';

export default function Page() {
  return <App turnstileSiteKey={turnstileSiteKey} />;
}
