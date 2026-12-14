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
