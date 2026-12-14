import mongoose from 'mongoose';
import request from 'supertest';
import { app } from '../../app';
import { internalApp } from '../../internal-app';
import { User } from '../../models/user';

const createUser = async () => {
  const user = User.build({
    id: new mongoose.Types.ObjectId().toHexString(),
    email: 'test@test.com',
  });
  await user.save();
  return user;
};

it('returns the record', async () => {
  const user = await createUser();

  const response = await request(internalApp)
    .get(`/internal/users/${user.id}`)
    .expect(200);

  expect(response.body.id).toEqual(user.id);
  expect(response.body.email).toEqual('test@test.com');
});

it('returns a 404 for an unknown user', async () => {
  const id = new mongoose.Types.ObjectId().toHexString();

  await request(internalApp).get(`/internal/users/${id}`).expect(404);
});

it('does not serve the route on the public app', async () => {
  const user = await createUser();

  await request(app).get(`/internal/users/${user.id}`).expect(404);
});
