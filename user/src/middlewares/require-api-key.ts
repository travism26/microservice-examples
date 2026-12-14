import { createHash, timingSafeEqual } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { NotAuthorizedError } from '@rickjms/microservices-common';

const sha256 = (value: string) => createHash('sha256').update(value).digest();

export const requireApiKey = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const key = req.header('x-api-key');
  const expectedKey = process.env.USER_INTERNAL_API_KEY!;

  // timingSafeEqual needs inputs of equal length, so compare digests
  if (!key || !timingSafeEqual(sha256(key), sha256(expectedKey))) {
    throw new NotAuthorizedError();
  }

  next();
};
