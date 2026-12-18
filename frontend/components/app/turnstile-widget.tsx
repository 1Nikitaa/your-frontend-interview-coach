'use client';

import { useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import Script from 'next/script';

type TurnstileWidgetId = string;
type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme?: 'auto' | 'light' | 'dark';
      callback: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    }
  ) => TurnstileWidgetId;
  reset: (widgetId: TurnstileWidgetId) => void;
  remove: (widgetId: TurnstileWidgetId) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export interface TurnstileHandle {
  /** Turnstile tokens are single-use: reset after every attempt to get a fresh one. */
  reset: () => void;
}

interface TurnstileWidgetProps {
  siteKey: string;
  action: string;
  onToken: (token: string) => void;
  ref?: React.Ref<TurnstileHandle>;
  className?: string;
}

/** Cloudflare Turnstile bot check, rendered explicitly so it can be reset between attempts. */
export function TurnstileWidget({
  siteKey,
  action,
  onToken,
  ref,
  className,
}: TurnstileWidgetProps) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<TurnstileWidgetId | null>(null);

  const render = useCallback(() => {
    if (!container.current || widgetId.current !== null || !window.turnstile) return;
    widgetId.current = window.turnstile.render(container.current, {
      sitekey: siteKey,
      action,
      theme: 'auto',
      callback: onToken,
      'expired-callback': () => onToken(''),
      'error-callback': () => onToken(''),
    });
  }, [siteKey, action, onToken]);

  useImperativeHandle(ref, () => ({
    reset: () => {
      onToken('');
      if (widgetId.current !== null) window.turnstile?.reset(widgetId.current);
    },
  }));

  // The script may already be loaded when this view mounts again after a call ends.
  useEffect(() => {
    render();
    return () => {
      if (widgetId.current !== null) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [render]);

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={render}
      />
      <div ref={container} className={className} />
    </>
  );
}
