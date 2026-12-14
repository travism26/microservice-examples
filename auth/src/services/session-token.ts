import jwt from 'jsonwebtoken';

export const signSessionToken = (user: { id?: any; email: string }): string =>
  jwt.sign(
    { id: user.id, email: user.email },
    process.env.JWT_PRIVATE_KEY!,
    { algorithm: 'ES256' }
  );
