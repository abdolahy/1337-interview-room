import { IS_STAFF_PORTAL } from './config.js';

const PORTAL_HEADER = { 'X-Room-Portal': IS_STAFF_PORTAL ? 'staff' : 'student' };

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export const isSessionExpired = error => error instanceof ApiError && error.status === 401;

async function request(path, options) {
  const response = await fetch(`/api/${path}`, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new ApiError(data?.error || 'Request failed', response.status);
  return data;
}

export const get = path => request(path, { headers: PORTAL_HEADER });

export const post = (path, body) => request(path, {
  method: 'POST',
  headers: { ...PORTAL_HEADER, 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});
