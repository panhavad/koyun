import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPair, SignJWT } from 'jose';
import { GoogleLogin } from './google.js';
import { Store } from './store.js';

const ID = 'game.apps.googleusercontent.com', SECRET = 'GOCSPX-test';
const { publicKey, privateKey } = await generateKeyPair('RS256');
const token = (claims, aud = ID) => new SignJWT({ email: 'a@x.com', email_verified: true, ...claims }).setProtectedHeader({ alg: 'RS256' }).setSubject('42').setIssuer('https://accounts.google.com').setAudience(aud).setExpirationTime('5m').sign(privateKey);
const google = reply => { const calls = []; return { calls, g: new GoogleLogin({ keys: publicKey, fetch: async (url, o) => { calls.push(o.body); const [status, body] = await reply(); return { ok: status === 200, json: async () => body }; } }) }; };
const back = (flow, o = {}) => new URLSearchParams({ state: flow.state, code: 'abc', ...o });

test('google: a valid login sends the secret to Google and returns the profile', async () => {
  let flow;
  const { g, calls } = google(async () => [200, { id_token: await token({ nonce: flow.nonce }) }]), b = g.begin(ID, 'https://koyun.example');
  flow = b.flow;
  assert.ok(!b.url.includes(flow.verifier));
  assert.equal(new URL(b.url).searchParams.get('redirect_uri'), 'https://koyun.example/api/auth/google/callback');
  assert.equal((await g.finish(back(flow), flow, ID, SECRET)).sub, '42');
  assert.deepEqual([calls[0].get('client_secret'), calls[0].get('code_verifier')], [SECRET, flow.verifier]);
});

test('google: forged state, replayed nonce, other audiences and cancelled logins are refused', async () => {
  let id = '';
  const { g, calls } = google(async () => [200, { id_token: id }]), { flow } = g.begin(ID, 'https://koyun.example');
  await assert.rejects(g.finish(back(flow, { state: 'forged' }), flow, ID, SECRET), { code: 'expired' });
  await assert.rejects(g.finish(back(flow), null, ID, SECRET), { code: 'expired' });
  await assert.rejects(g.finish(back(flow, { error: 'access_denied' }), flow, ID, SECRET), { code: 'cancelled' });
  assert.equal(calls.length, 0);
  id = await token({ nonce: 'old' });
  await assert.rejects(g.finish(back(flow), flow, ID, SECRET), { code: 'failed' });
  id = await token({ nonce: flow.nonce }, 'someone-else');
  await assert.rejects(g.finish(back(flow), flow, ID, SECRET), { code: 'failed' });
});

test('google: a wrong client secret is reported as a setup problem', async () => {
  const { g } = google(async () => [401, { error: 'invalid_client' }]), { flow } = g.begin(ID, 'https://koyun.example');
  await assert.rejects(g.finish(back(flow), flow, ID, 'bad'), { code: 'setup' });
});

test('store: the client secret persists but never appears in the config', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koyun-')), s = new Store(dir);
  s.setConfig({ googleEnabled: true, googleClientId: ID, googleClientSecret: SECRET });
  assert.equal(s.googleReady, true);
  assert.ok(!JSON.stringify(s.config).includes(SECRET));
  s.touchUser('g', { name: 'Dara' }); s.garage('g', { money: 5000, up: { tyres: 2 } }); assert.equal(s.garage('g', { money: 9e9 }).money, 5000, 'guest progress is imported once');
  s.setConfig({ googleClientSecret: '', laps: 2 });
  assert.equal(new Store(dir).garage('g').up.tyres, 2);
  assert.equal(new Store(dir).googleSecret, SECRET);
  fs.rmSync(dir, { recursive: true });
});
