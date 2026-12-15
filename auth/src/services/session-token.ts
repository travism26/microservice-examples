import jwt from 'jsonwebtoken';

// Nothing can revoke a token, so this is how long a stolen one works.
// There is no refresh token, so it is also how often people sign in again.
// The session cookie in app.ts uses the same value.
export const SESSION_LIFETIME_SECONDS = 8 * 60 * 60;

export const signSessionToken = (user: { id?: any; email: string }): string =>
  jwt.sign(
    { id: user.id, email: user.email },
    process.env.JWT_PRIVATE_KEY!,
    { algorithm: 'ES256', expiresIn: SESSION_LIFETIME_SECONDS }
  );
