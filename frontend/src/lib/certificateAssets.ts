import { API_BASE, ApiError, apiErrorMessage, messageOf } from './api';

export const missingApi = 'Certificate API not found on the active server — redeploy backend or check NEXT_PUBLIC_API_URL';

export function certificateError(error: unknown) {
  const message = messageOf(error);
  if (/route not found|cannot (get|post) .*certificates/i.test(message) ||
      (error instanceof ApiError && error.status === 404 &&
        /invalid response|request failed|could not download file|upload failed|^not found$/i.test(message))) return missingApi;
  return message;
}

export async function asset(path: string, token: string, signal?: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    try {
      const timeout = AbortSignal.timeout(30000);
      const response = await fetch(API_BASE + path, { headers: { Authorization: 'Bearer ' + token },
        cache:'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (response.ok) return response;
      const body = await response.json().catch(() => null);
      throw new ApiError(response.status, apiErrorMessage(body, 'Certificate request failed.'));
    } catch (error) {
      if (signal?.aborted || attempt >= 2 || (error instanceof ApiError && ![502,503,504].includes(error.status))) throw error;
      await new Promise(resolve => setTimeout(resolve, 650 * (attempt + 1)));
    }
  }
}
