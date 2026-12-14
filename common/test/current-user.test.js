const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieSession = require('cookie-session');
const jwt = require('jsonwebtoken');
const { currentUser, requireAuth, errorHandler } = require('../build');

const user = { id: '1', email: 'test@test.com' };
const KEY = 'test-key';
let server;

before(async () => {
  process.env.JWT_KEY = KEY;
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

const good = () => jwt.sign(user, KEY);
const bad = {
  'no token': () => undefined,
  'a tampered token': () => {
    const [header, , signature] = good().split('.');
    const payload = Buffer.from(JSON.stringify({ ...user, id: '2' })).toString('base64url');
    return [header, payload, signature].join('.');
  },
  'a token signed with another key': () => jwt.sign(user, 'other-key'),
  'an expired token': () => jwt.sign(user, KEY, { expiresIn: -1 }),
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
