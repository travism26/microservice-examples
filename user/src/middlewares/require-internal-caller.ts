import { createHash, timingSafeEqual } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { NotAuthorizedError } from '@rickjms/microservices-common';

const ALLOWED_CALLER = 'spiffe://cluster.local/ns/default/sa/notifications';

const sha256 = (value: string) => createHash('sha256').update(value).digest();

// The Istio proxy appends the identity of the caller to the end of this header. A
// caller can forge the entries before it, so the match must stay anchored with $.
// Port 3001 listens on localhost only, so every request comes through the proxy.
const hasAllowedSvid = (req: Request) => {
  const uri = req
    .header('x-forwarded-client-cert')
    ?.match(/;URI=(spiffe:\/\/[^;,"]+)$/)?.[1];
  return uri === ALLOWED_CALLER;
};

const hasApiKey = (req: Request) => {
  const key = req.header('x-api-key');
  const expectedKey = process.env.USER_INTERNAL_API_KEY!;
  // timingSafeEqual needs inputs of equal length, so compare digests
  return !!key && timingSafeEqual(sha256(key), sha256(expectedKey));
};

export const requireInternalCaller = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const method = hasAllowedSvid(req)
    ? 'svid'
    : hasApiKey(req)
      ? 'api-key'
      : null;
  if (!method) {
    console.log('Internal request refused');
    throw new NotAuthorizedError();
  }

  console.log(`Internal request accepted by ${method}`);
  next();
};
