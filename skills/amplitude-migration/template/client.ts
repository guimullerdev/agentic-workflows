import * as amplitude from '@amplitude/analytics-browser';
import { EVENTS, EventName, EventProps, USER_PROPERTIES, UserProps } from './events';
import { scrub } from './privacy';

export interface AnalyticsConfig { apiKey?: string; serverZone?: 'US' | 'EU'; appVersion?: string }

let started = false;

function pick(source: object, allowed: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  Object.keys(source).forEach((k) => {
    if (allowed.indexOf(k) >= 0) out[k] = (source as Record<string, unknown>)[k];
    else if (process.env.NODE_ENV !== 'production') console.warn(`[analytics] "${k}" is not in the tracking plan and was dropped`);
  });
  return out;
}

// Never lets analytics break the app.
function safely(fn: () => void): void {
  if (!started) return;
  try { fn(); } catch (e) { if (process.env.NODE_ENV !== 'production') console.warn('[analytics]', e); }
}

/** Call once, in the browser, after consent: init() creates cookies. */
export function initAnalytics(config: AnalyticsConfig): void {
  if (started || typeof window === 'undefined' || !config.apiKey) return;
  started = true;
  // Before init(), so that it also sees the first events.
  amplitude.add({
    name: 'privacy-scrubber',
    type: 'enrichment',
    execute: async (event) => {
      event.event_properties = scrub(event.event_properties, event.event_type);
      event.user_properties = scrub(event.user_properties);
      return event;
    },
  });
  amplitude.init(config.apiKey, {
    serverZone: config.serverZone || 'US',
    appVersion: config.appVersion,
    remoteConfig: { fetchRemoteConfig: false }, // otherwise the Amplitude UI can turn autocapture back on
    autocapture: {
      pageViews: true,
      sessions: true,
      // These two write URL, title and referrer AFTER custom plugins run, so the scrubber cannot see them.
      pageUrlEnrichment: false,
      attribution: { trackingMethod: 'userProperty' },
      formInteractions: false,
      fileDownloads: false,
      elementInteractions: false,
    },
  });
}

export function track<E extends EventName>(event: E, props: EventProps<E> = {} as EventProps<E>): void {
  safely(() => { amplitude.track(event, pick(props, EVENTS[event])); });
}

/** id: the internal, stable id (5+ characters). Never an e-mail, CPF or CNPJ. */
export function identifyUser(id: string, props: UserProps = {}): void {
  safely(() => {
    if (scrub(id) !== id) return;
    amplitude.setUserId(id);
    const identify = new amplitude.Identify();
    const allowed = pick(props, USER_PROPERTIES);
    Object.keys(allowed).forEach((k) => identify.set(k, allowed[k] as string));
    amplitude.identify(identify);
  });
}

export function resetUser(): void { safely(() => amplitude.reset()); }
export function setOptOut(value: boolean): void { safely(() => amplitude.setOptOut(value)); }
