// Generated from tracking-plan.md. An event or property that is not here does not leave the browser.
export const EVENTS = {
  'Sign Up Completed': ['plan', 'step'],
  'Customer Searched': ['resultCount', 'cpf'],
} as const;
export type EventName = keyof typeof EVENTS;
export type EventProps<E extends EventName> = { [K in (typeof EVENTS)[E][number]]?: string | number | boolean | string[] };

export const USER_PROPERTIES = ['plan', 'role'] as const;
export type UserProps = { [K in (typeof USER_PROPERTIES)[number]]?: string | number | boolean };

// Exceptions the user approved in decisions.md: "<event>.<property>" → decision id.
export const RAW_ALLOWED: Record<string, string> = { 'Customer Searched.cpf': 'D-001' };
