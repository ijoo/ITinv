// Login admin dengan akun Google (OpenID Connect, authorization code + PKCE). State, nonce, dan verifier
// disimpan di cookie bertanda tangan (HMAC AUTH_SECRET), berlaku 10 menit.
import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { googleConfig, googleRedirectUri, safeEqual, secureCookies, sign, unsign } from './auth';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const STATE_COOKIE = 'itinv_oauth';
const STATE_SECONDS = 600;

export class GoogleAuthError extends Error {}

const b64 = (b: Buffer) => b.toString('base64url');

export async function googleAuthUrl(): Promise<string> {
  const cfg = await googleConfig();
  const oauth = { state: b64(randomBytes(24)), nonce: b64(randomBytes(24)), verifier: b64(randomBytes(48)), time: Math.floor(Date.now() / 1000) };
  (await cookies()).set(STATE_COOKIE, sign(Buffer.from(JSON.stringify(oauth)).toString('base64url')), {
    httpOnly: true, secure: secureCookies(), sameSite: 'lax', path: '/auth/', maxAge: STATE_SECONDS,
  });
  const params = new URLSearchParams({
    client_id: cfg.client_id,
    redirect_uri: googleRedirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state: oauth.state,
    nonce: oauth.nonce,
    code_challenge: b64(createHash('sha256').update(oauth.verifier).digest()),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  if (cfg.domains.length === 1) params.set('hd', cfg.domains[0]); // hanya petunjuk; domain tetap dicek di server
  return AUTH_URL + '?' + params.toString();
}

/**
 * Periksa isi id_token. Token diterima langsung dari Google lewat HTTPS dengan client secret, jadi tanda tangannya
 * tidak perlu diverifikasi ulang (OpenID Connect Core 3.1.3.7).
 */
export function checkClaims(idToken: string, nonce: string, cfg: { client_id: string; domains: string[] }): { email: string; name: string } {
  const parts = idToken.split('.');
  let claims: Record<string, unknown> | null = null;
  try {
    claims = parts.length === 3 ? JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) : null;
  } catch {
    claims = null;
  }
  if (!claims || typeof claims !== 'object') throw new GoogleAuthError('Jawaban Google tidak dikenali. Coba lagi.');
  const ok = ['https://accounts.google.com', 'accounts.google.com'].includes(String(claims.iss ?? ''))
    && claims.aud === cfg.client_id
    && Number(claims.exp ?? 0) > Date.now() / 1000 - 60
    && safeEqual(nonce, String(claims.nonce ?? ''));
  if (!ok) throw new GoogleAuthError('Login Google tidak valid. Coba lagi.');
  const email = String(claims.email ?? '').toLowerCase();
  if (email === '' || claims.email_verified !== true) throw new GoogleAuthError('Email akun Google ini belum terverifikasi.');
  const domain = email.split('@')[1] ?? '';
  if (!cfg.domains.includes(domain)) {
    throw new GoogleAuthError('Akun ' + email + ' tidak bisa dipakai. Masuk dengan email sekolah (@' + cfg.domains.join(', @') + ').');
  }
  const name = String(claims.name ?? '').trim();
  return { email, name: Array.from(name || email.split('@')[0]).slice(0, 80).join('') };
}

/** Proses kembalinya pengguna dari Google; mengembalikan email yang terverifikasi. */
export async function googleCallback(query: URLSearchParams): Promise<{ email: string; name: string }> {
  const jar = await cookies();
  const raw = unsign(jar.get(STATE_COOKIE)?.value);
  jar.set(STATE_COOKIE, '', { path: '/auth/', maxAge: 0 });
  const err = query.get('error');
  if (err) throw new GoogleAuthError(err === 'access_denied' ? 'Login Google dibatalkan.' : 'Login Google gagal. Coba lagi.');
  let oauth: { state: string; nonce: string; verifier: string; time: number } | null = null;
  try {
    oauth = raw ? JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) : null;
  } catch {
    oauth = null;
  }
  const code = query.get('code');
  if (!oauth || Date.now() / 1000 - oauth.time > STATE_SECONDS || !safeEqual(oauth.state, query.get('state') ?? '') || !code) {
    throw new GoogleAuthError('Sesi login kedaluwarsa. Silakan coba lagi.');
  }
  const cfg = await googleConfig();
  let json: Record<string, unknown> = {};
  let status = 0;
  try {
    const res = await fetch(process.env.GOOGLE_TOKEN_URL || TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        code, client_id: cfg.client_id, client_secret: cfg.client_secret, redirect_uri: googleRedirectUri(),
        grant_type: 'authorization_code', code_verifier: oauth.verifier,
      }),
      signal: AbortSignal.timeout(15000),
    });
    status = res.status;
    json = await res.json().catch(() => ({}));
  } catch (e) {
    console.error('Google token error:', e);
  }
  if (status !== 200 || typeof json.id_token !== 'string') {
    console.error('Google token error ' + status + ': ' + JSON.stringify(json).slice(0, 300));
    throw new GoogleAuthError('Google tidak bisa memverifikasi login. Coba lagi.');
  }
  return checkClaims(json.id_token, oauth.nonce, cfg);
}
