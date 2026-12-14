const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const express = require('express');
const cookieSession = require('cookie-session');
const jwt = require('jsonwebtoken');
const { currentUser, requireAuth, errorHandler } = require('../build');

const user = { id: '1', email: 'test@test.com' };
const newKeyPair = () =>
  generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const { publicKey, privateKey } = newKeyPair();
let server;

before(async () => {
  process.env.JWT_PUBLIC_KEY = publicKey;
  const app = express();
  app.use(cookieSession({ signed: false }), currentUser);
  app.get('/open', (req, res) => res.send({ email: req.currentUser?.email ?? null }));
  app.get('/private', requireAuth, (req, res) => res.send({ email: req.currentUser.email }));
  app.use(errorHandler);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
});
after(() => server.close());

const get = (path, token) => {
  const session = Buffer.from(JSON.stringify({ jwt: token })).toString('base64');
  return fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    headers: token ? { cookie: `session=${session}` } : {},
  });
};

const sign = (key, options) => jwt.sign(user, key, { algorithm: 'ES256', ...options });
const good = () => sign(privateKey);
const bad = {
  'no token': () => undefined,
  'a tampered token': () => {
    const [header, , signature] = good().split('.');
    const payload = Buffer.from(JSON.stringify({ ...user, id: '2' })).toString('base64url');
    return [header, payload, signature].join('.');
  },
  'a token signed with another private key': () => sign(newKeyPair().privateKey),
  'a token signed with a shared key': () => jwt.sign(user, 'old-shared-key'),
  'a token signed with the public key as a shared key': () => jwt.sign(user, publicKey, { algorithm: 'HS256' }),
  'an unsigned token': () => jwt.sign(user, '', { algorithm: 'none' }),
  'an expired token': () => sign(privateKey, { expiresIn: -1 }),
  'a value that is not a token': () => 'garbage',
};

test('a good token reaches the private route', async () => {
  const res = await get('/private', good());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { email: user.email });
});

for (const [name, token] of Object.entries(bad)) {
  test(`${name} gets 401 from a private route`, async () => {
    assert.equal((await get('/private', token())).status, 401);
  });

  test(`${name} counts as signed out on an open route`, async () => {
    const res = await get('/open', token());
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { email: null });
  });
}
