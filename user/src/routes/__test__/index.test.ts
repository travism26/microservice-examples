import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../../app';

const createUser = async (email: String) => {
  const cookie = global.signin();
  return request(app)
    .post('/api/user')
    .set('Cookie', cookie)
    .send({ email, firstName: 'Test', lastName: 'User' });
};

it('does not list users, even for a signed-in person', async () => {
  await createUser('travis1@test.com');

  await request(app)
    .get('/api/user')
    .set('Cookie', global.signin())
    .send()
    .expect(404);
});

it('returns a 401 if not authenticated', async () => {
  const user = await createUser('test@test.com');

  await request(app).get(`/api/user/${user.body.id}`).send().expect(401);
});

it('returns a 200 on fetching user', async () => {
  const user = await createUser('test@test.com');

  const response = await request(app)
    .get(`/api/user/${user.body.id}`)
    .set('Cookie', global.signin())
    .send()
    .expect(200);

  expect(response.body.email).toEqual('test@test.com');
});

it('returns a 401 for a token signed with a shared key', async () => {
  const token = jwt.sign({ id: '1', email: 'test@test.com' }, 'old-shared-key');

  await request(app)
    .get('/api/user/1')
    .set('Cookie', global.sessionCookie(token))
    .send()
    .expect(401);
});
