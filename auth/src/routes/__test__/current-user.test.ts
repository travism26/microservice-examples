import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../../app';

const sessionToken = (cookie: string[]): string => {
  const session = cookie[0].split(';')[0].replace('session=', '');
  return JSON.parse(Buffer.from(session, 'base64').toString()).jwt;
};

// supertest does not handle cookies automatically
// so we need to manually extract the cookie from the response
// and then pass it to the subsequent requests
it('responds with details about the current user', async () => {
  const cookie = await global.signin();
  const response = await request(app)
    .get('/api/auth/currentuser')
    .set('Cookie', cookie)
    .send()
    .expect(200);
  expect(response.body.currentUser.email).toEqual('test@test.com');
});

it('responds with null if not authenticated', async () => {
  const response = await request(app)
    .get('/api/auth/currentuser')
    .send()
    .expect(200);
  expect(response.body.currentUser).toEqual(undefined);
});

it('signs the session token so that only the public key is needed to verify it', async () => {
  const token = sessionToken(await global.signin());

  const payload = jwt.verify(token, process.env.JWT_PUBLIC_KEY!, {
    algorithms: ['ES256'],
  });
  expect(payload).toMatchObject({ email: 'test@test.com' });
});

it('treats a token signed with a shared key as signed out', async () => {
  const token = jwt.sign({ id: '1', email: 'test@test.com' }, 'old-shared-key');
  const session = Buffer.from(JSON.stringify({ jwt: token })).toString('base64');

  const response = await request(app)
    .get('/api/auth/currentuser')
    .set('Cookie', [`session=${session}`])
    .send()
    .expect(200);
  expect(response.body.currentUser).toEqual(undefined);
});
