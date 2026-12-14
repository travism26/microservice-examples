import { randomBytes } from 'crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { app } from '../../app';
import { internalApp } from '../../internal-app';
import { User } from '../../models/user';

const apiKey = randomBytes(32).toString('hex');

beforeAll(() => {
  process.env.USER_INTERNAL_API_KEY = apiKey;
});

const createUser = async () => {
  const user = User.build({
    id: new mongoose.Types.ObjectId().toHexString(),
    email: 'test@test.com',
  });
  await user.save();
  return user;
};

it('returns the record for the right key', async () => {
  const user = await createUser();

  const response = await request(internalApp)
    .get(`/internal/users/${user.id}`)
    .set('x-api-key', apiKey)
    .expect(200);

  expect(response.body.id).toEqual(user.id);
  expect(response.body.email).toEqual('test@test.com');
});

const svid = (serviceAccount: string) =>
  `By=spiffe://cluster.local/ns/default/sa/user;Hash=abc;Subject="";URI=spiffe://cluster.local/ns/default/sa/${serviceAccount}`;

it('returns the record for the identity of notifications', async () => {
  const user = await createUser();

  const response = await request(internalApp)
    .get(`/internal/users/${user.id}`)
    .set('x-forwarded-client-cert', svid('notifications'))
    .expect(200);

  expect(response.body.id).toEqual(user.id);
});

it.each([
  ['another identity', svid('intruder')],
  ['a longer service account name', svid('notifications-2')],
  [
    'an allowed identity before the real one',
    `${svid('notifications')},${svid('intruder')}`,
  ],
  ['no URI', 'By=x;Hash=abc;Subject=""'],
])('returns a 401 for %s without a key', async (_, header) => {
  const user = await createUser();

  await request(internalApp)
    .get(`/internal/users/${user.id}`)
    .set('x-forwarded-client-cert', header)
    .expect(401);
});

it('logs the method of each request, but never the key', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation();
  const user = await createUser();
  const get = () => request(internalApp).get(`/internal/users/${user.id}`);

  await get()
    .set('x-forwarded-client-cert', svid('notifications'))
    .set('x-api-key', apiKey);
  await get().set('x-api-key', apiKey);
  await get();

  expect(log.mock.calls.flat()).toEqual([
    'Internal request accepted by svid',
    'Internal request accepted by api-key',
    'Internal request refused',
  ]);
  log.mockRestore();
});

it('returns a 401 for a wrong key', async () => {
  const user = await createUser();

  await request(internalApp)
    .get(`/internal/users/${user.id}`)
    .set('x-api-key', randomBytes(32).toString('hex'))
    .expect(401);
});

it('returns a 401 without a key', async () => {
  const user = await createUser();

  await request(internalApp).get(`/internal/users/${user.id}`).expect(401);
});

it('returns a 401 for a signed-in person without a key', async () => {
  const user = await createUser();

  await request(internalApp)
    .get(`/internal/users/${user.id}`)
    .set('Cookie', global.signin(user.id))
    .expect(401);
});

it('returns a 404 for an unknown user', async () => {
  const id = new mongoose.Types.ObjectId().toHexString();

  await request(internalApp)
    .get(`/internal/users/${id}`)
    .set('x-api-key', apiKey)
    .expect(404);
});

it('does not serve the route on the public app', async () => {
  const user = await createUser();

  await request(app)
    .get(`/internal/users/${user.id}`)
    .set('x-api-key', apiKey)
    .expect(404);
});
