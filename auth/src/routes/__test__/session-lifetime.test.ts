import request from 'supertest';
import { app } from '../../app';

const EIGHT_HOURS = 8 * 60 * 60 * 1000;
const credentials = { email: 'test@test.com', password: 'password' };

const getCurrentUser = async (cookie: string[]) => {
  const response = await request(app)
    .get('/api/auth/currentuser')
    .set('Cookie', cookie)
    .expect(200);
  return response.body.currentUser;
};

const signUp = () => request(app).post('/api/auth/signup').send(credentials);
const signIn = () => request(app).post('/api/auth/signin').send(credentials);

beforeEach(async () => {
  await signUp().expect(201);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it.each([
  ['sign-up', () => signUp().send({ email: 'new@test.com' })],
  ['sign-in', signIn],
])('ends the session from %s after eight hours', async (_name, start) => {
  const cookie = (await start()).get('Set-Cookie')!;
  const now = Date.now();

  jest.spyOn(Date, 'now').mockReturnValue(now + EIGHT_HOURS - 60_000);
  expect(await getCurrentUser(cookie)).toBeDefined();

  jest.spyOn(Date, 'now').mockReturnValue(now + EIGHT_HOURS + 60_000);
  expect(await getCurrentUser(cookie)).toBeUndefined();
});

it('gives the cookie the same lifetime as the token', async () => {
  const cookie = (await signIn().expect(200)).get('Set-Cookie')![0];

  const expires = Date.parse(cookie.match(/expires=([^;]+)/i)?.[1] ?? '');
  expect(Math.abs(expires - Date.now() - EIGHT_HOURS)).toBeLessThan(60_000);
});
