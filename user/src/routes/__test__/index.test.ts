import request from 'supertest';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { app } from '../../app';
import { User } from '../../models/user';

const createUser = async (email: string) => {
  const user = User.build({
    id: new mongoose.Types.ObjectId().toHexString(),
    email,
    firstName: 'Test',
    lastName: 'User',
  });
  await user.save();
  return user;
};

it('does not list users, even for a signed-in person', async () => {
  const user = await createUser('travis1@test.com');

  await request(app)
    .get('/api/user')
    .set('Cookie', global.signin(user.id))
    .send()
    .expect(404);
});

it('does not create a user record on request', async () => {
  await request(app)
    .post('/api/user')
    .set('Cookie', global.signin())
    .send({ firstName: 'Test', lastName: 'User' })
    .expect(404);

  expect(await User.countDocuments()).toEqual(0);
});

it('returns a 401 if not authenticated', async () => {
  const user = await createUser('test@test.com');

  await request(app).get(`/api/user/${user.id}`).send().expect(401);
});

it("returns the caller's own record", async () => {
  const user = await createUser('test@test.com');

  const response = await request(app)
    .get(`/api/user/${user.id}`)
    .set('Cookie', global.signin(user.id))
    .send()
    .expect(200);

  expect(response.body.id).toEqual(user.id);
  expect(response.body.email).toEqual('test@test.com');
});

it("returns a 401 for another person's record", async () => {
  const user = await createUser('test@test.com');

  const response = await request(app)
    .get(`/api/user/${user.id}`)
    .set('Cookie', global.signin())
    .send()
    .expect(401);

  expect(JSON.stringify(response.body)).not.toContain('test@test.com');
});

it('returns a 401 for a token signed with a shared key', async () => {
  const token = jwt.sign({ id: '1', email: 'test@test.com' }, 'old-shared-key');

  await request(app)
    .get('/api/user/1')
    .set('Cookie', global.sessionCookie(token))
    .send()
    .expect(401);
});
