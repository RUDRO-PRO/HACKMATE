export const feedbackEvent = 'hackmate:feedback';
export type Feedback = { message: string; kind: 'success' | 'info' | 'error'; celebrate?: boolean };

export function notify(message: string, kind: Feedback['kind'] = 'success', celebrate = false) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<Feedback>(feedbackEvent, { detail: { message, kind, celebrate } }));
  }
}
