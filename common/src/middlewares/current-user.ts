import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

interface UserPayload {
  id: string;
  email: string;
}

// modify the existing Request interface
// by adding the currentUser property to it
// and assign it the value of the UserPayload interface
// we are doing this so that we can use the currentUser property
// in other middlewares
declare global {
  namespace Express {
    interface Request {
      currentUser?: UserPayload;
    }
  }
}

export const currentUser = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  // if there is a jwt, we will try to verify it
  // if it is valid, we will set req.currentUser to its payload
  // if it is not valid, the person counts as signed out
  if (!req.session?.jwt) {
    return next();
  }

  try {
    // auth signs with the private key, so this key can verify but not sign
    const payload = jwt.verify(req.session.jwt, process.env.JWT_PUBLIC_KEY!, {
      algorithms: ['ES256'],
    }) as UserPayload;

    // we are going to modify the existing req object
    // by adding the currentUser property to it
    // and assign it the value of the payload
    // we are doing this so that we can use the currentUser property
    // in other middlewares
    req.currentUser = payload;
  } catch (err) {
    // leave req.currentUser unset, so requireAuth answers with a 401
  }

  next();
};
