// Lichess login (OAuth with PKCE, no server needed) and the API calls we use.
// Docs: https://lichess.org/api

const LICHESS = 'https://lichess.org';
const CLIENT_ID = 'drills-openings-app';
const SCOPES = 'study:read';
const PENDING_KEY = 'drills.oauth.pending';

export class AuthError extends Error {}

/** Where Lichess sends the user back after login: the app's own folder. */
export function redirectUri() {
  return new URL('./', location.href).href;
}

/** Leave the app for the Lichess login page. */
export async function startLogin() {
  const verifier = randomString(48);
  const state = randomString(16);
  const redirect = redirectUri();
  localStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, state, redirect }));
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: redirect,
    code_challenge_method: 'S256',
    code_challenge: await sha256(verifier),
    scope: SCOPES,
    state,
  });
  location.assign(`${LICHESS}/oauth?${params}`);
}

/**
 * If the current URL is the return from the Lichess login page, finish logging in.
 * Returns null when the URL isn't a login return; throws a friendly Error if login failed.
 */
export async function finishLogin(url) {
  const p = url.searchParams;
  if (!p.has('code') && !p.has('error')) return null;

  let pending = null;
  try { pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch { /* ignore */ }
  localStorage.removeItem(PENDING_KEY);

  if (p.has('error')) {
    throw new Error(p.get('error') === 'access_denied'
      ? 'Login was cancelled on Lichess.'
      : `Lichess login failed: ${p.get('error_description') || p.get('error')}`);
  }
  if (!pending || pending.state !== p.get('state')) {
    throw new Error('Login could not be verified. Please try again.');
  }

  const res = await fetch(`${LICHESS}/api/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: p.get('code'),
      code_verifier: pending.verifier,
      redirect_uri: pending.redirect,
      client_id: CLIENT_ID,
    }),
  });
  if (!res.ok) throw new Error(`Lichess login failed (error ${res.status}). Please try again.`);
  const json = await res.json();
  return {
    token: json.access_token,
    expiresAt: json.expires_in ? Date.now() + json.expires_in * 1000 : null,
  };
}

export async function getAccount(token) {
  return (await call('/api/account', token)).json();
}

/** All studies by a user (private ones too when the token belongs to that user). */
export async function listStudies(token, username) {
  const text = await (await call(`/api/study/by/${encodeURIComponent(username)}`, token)).text();
  return text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

/** Full PGN of a study: every chapter, with comments, arrows and orientation. */
export async function getStudyPgn(token, studyId) {
  const q = 'clocks=false&comments=true&variations=true&orientation=true';
  return (await call(`/api/study/${encodeURIComponent(studyId)}.pgn?${q}`, token)).text();
}

/** Revoke the token on Lichess (best effort). */
export async function revokeToken(token) {
  try {
    await fetch(`${LICHESS}/api/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
  } catch { /* offline: the token just stays valid until it expires */ }
}

// ---------------------------------------------------------------------------

async function call(path, token) {
  let res;
  try {
    res = await fetch(LICHESS + path, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new OfflineError("Couldn't reach Lichess.");
  }
  if (res.status === 401) throw new AuthError('Your Lichess login has expired. Please log in again.');
  if (res.status === 429) throw new Error('Lichess is limiting requests right now. Wait a minute, then sync again.');
  if (!res.ok) throw new Error(`Lichess returned an error (${res.status}).`);
  return res;
}

export class OfflineError extends Error {}

function randomString(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return base64url(a);
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return base64url(new Uint8Array(digest));
}

function base64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
