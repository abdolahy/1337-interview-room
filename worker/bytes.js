export const toHex = buffer =>
  Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');

/** Bytes for a hex string, or null when it is not valid hex. */
export const fromHex = text =>
  typeof text === 'string' && /^(?:[a-f0-9]{2})+$/i.test(text)
    ? Uint8Array.from(text.match(/../g), pair => parseInt(pair, 16))
    : null;

export const fromBase64 = text => Uint8Array.from(atob(text), character => character.charCodeAt(0));

/** 32 random bytes as 64 hex characters. */
export const randomToken = () => toHex(crypto.getRandomValues(new Uint8Array(32)));

export const isToken = text => /^[a-f0-9]{64}$/.test(text);

export const sha256 = async text =>
  toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
