import { ImageResponse } from 'next/og';
import { BRAND } from '@/lib/brand';

// Preview card shown when the link is shared (LinkedIn, Slack, email clients...).
export const alt = `${BRAND.name}, by ${BRAND.author.name}`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 72,
          background: 'linear-gradient(135deg, #0b0f1f 0%, #0a1a4a 60%, #002cf2 130%)',
          color: 'white',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 14,
              background: '#002cf2',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 34,
              fontWeight: 700,
            }}
          >
            {'</>'}
          </div>
          <div style={{ fontSize: 30, color: '#1fd5f9', fontWeight: 600 }}>
            Senior Frontend · mock interviews
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div style={{ fontSize: 80, fontWeight: 700, lineHeight: 1.05 }}>{BRAND.name}</div>
          <div style={{ fontSize: 34, color: '#c7d2fe', maxWidth: 950 }}>{BRAND.tagline}</div>
        </div>
        <div style={{ fontSize: 28, color: '#e0e7ff' }}>{`Built by ${BRAND.author.name}`}</div>
      </div>
    ),
    size
  );
}
