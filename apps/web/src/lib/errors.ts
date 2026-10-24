const TOO_MANY_REQUESTS_MESSAGE = 'Bạn đã thao tác quá nhiều lần. Vui lòng thử lại sau ít phút.';

/**
 * Extract a human readable message from an API error. The axios interceptor
 * copies the server message into `error.message`, but validation errors arrive
 * as an array in `response.data.message`, so check that first.
 * Rate-limited requests (HTTP 429) get a friendly "try again later" message.
 */
export const getErrorMessage = (error: unknown, fallback: string): string => {
  const err = error as {
    message?: unknown;
    response?: { status?: number; data?: { message?: unknown } };
  } | null;
  if (err?.response?.status === 429) return TOO_MANY_REQUESTS_MESSAGE;
  const candidates = [err?.response?.data?.message, err?.message];
  for (const msg of candidates) {
    if (Array.isArray(msg) && msg.length > 0) return msg.map(String).join(', ');
    if (typeof msg === 'string' && msg.trim() && !/^Request failed with status code/.test(msg)) return msg;
  }
  return fallback;
};
