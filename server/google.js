import crypto from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth', TOKEN = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const random = () => crypto.randomBytes(32).toString('base64url');
export const CALLBACK = '/api/auth/google/callback';

export class GoogleError extends Error {
  /** @param {'cancelled'|'expired'|'setup'|'failed'} code shown to the player as a short message */
  constructor(code, detail) { super(detail || code); this.code = code; }
}

/** OAuth 2.0 authorization code flow with PKCE. The client secret only ever travels server to Google. */
export class GoogleLogin {
  constructor({ fetch: f = globalThis.fetch, keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')) } = {}) { this.fetch = f; this.keys = keys; }

  /** Returns the Google URL to visit and the one-time values to keep in a signed cookie. */
  begin(clientId, origin) {
    const flow = { state: random(), nonce: random(), verifier: random(), redirect: origin + CALLBACK };
    const url = AUTH + '?' + new URLSearchParams({
      client_id: clientId, redirect_uri: flow.redirect, response_type: 'code', scope: 'openid email profile', prompt: 'select_account',
      state: flow.state, nonce: flow.nonce, code_challenge: crypto.createHash('sha256').update(flow.verifier).digest('base64url'), code_challenge_method: 'S256',
    });
    return { url, flow };
  }

  /** Validates the callback and returns the verified Google profile claims. */
  async finish(query, flow, clientId, clientSecret) {
    if (!flow?.state || query.get('state') !== flow.state) throw new GoogleError('expired', 'state mismatch or expired login');
    if (query.get('error')) throw new GoogleError(query.get('error') === 'access_denied' ? 'cancelled' : 'failed', query.get('error'));
    let r, t;
    try {
      r = await this.fetch(TOKEN, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ grant_type: 'authorization_code', code: query.get('code') || '', client_id: clientId, client_secret: clientSecret, redirect_uri: flow.redirect, code_verifier: flow.verifier }),
      });
      t = await r.json();
    } catch (e) { throw new GoogleError('failed', 'token request: ' + e.message); }
    if (!r.ok) throw new GoogleError(['invalid_client', 'unauthorized_client', 'redirect_uri_mismatch'].includes(t.error) ? 'setup' : 'failed', `token request refused: ${t.error} ${t.error_description || ''}`);
    let claims;
    try { ({ payload: claims } = await jwtVerify(String(t.id_token || ''), this.keys, { audience: clientId, issuer: ISSUERS })); } catch (e) { throw new GoogleError('failed', 'id token: ' + e.message); }
    if (claims.nonce !== flow.nonce) throw new GoogleError('failed', 'nonce mismatch');
    return claims;
  }
}
