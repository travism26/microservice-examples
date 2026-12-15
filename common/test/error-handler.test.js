const { test } = require('node:test');
const assert = require('node:assert/strict');
const { inspect } = require('node:util');
const express = require('express');
const { errorHandler } = require('../build');

test('a malformed JSON body gets 400 and stays out of the log', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const app = express();
  app.use(express.json(), errorHandler);
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));

  const res = await fetch(`http://127.0.0.1:${server.address().port}/`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"email":"test@test.com","pass":"hunter2"x}',
  });

  assert.equal(res.status, 400);
  const logged = log.mock.calls.map((call) => inspect(call.arguments)).join('\n');
  assert.match(logged, /SyntaxError/);
  assert.doesNotMatch(logged, /hunter2/);
});

test('an unexpected error is logged with its message', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const res = { status: () => res, send: () => res };

  errorHandler(new Error('database is down'), {}, res, () => {});

  const logged = log.mock.calls.map((call) => inspect(call.arguments)).join('\n');
  assert.match(logged, /database is down/);
});
