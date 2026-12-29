export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers
  }
});

export const fail = (message, status = 400) => json({ error: message }, status);

export function redirect(location, cookies = []) {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer'
  });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}

/** Browsers always send Origin on POST, so this blocks cross-site requests. */
export const isSameOrigin = (req, url) => req.headers.get('origin') === url.origin;

/** Parsed JSON object, or null when the body is anything else. */
export async function readJsonObject(req) {
  try {
    const body = await req.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

export function readCookie(req, name) {
  const pair = (req.headers.get('cookie') || '')
    .split(';')
    .map(part => part.trim())
    .find(part => part.startsWith(`${name}=`));
  return pair ? pair.slice(name.length + 1) : '';
}

export const buildCookie = (name, value, maxAge) =>
  `${name}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;

export const clearCookie = name => buildCookie(name, '', 0);
