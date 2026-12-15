import express, { Request, Response } from 'express';
import { NotFoundError } from '@rickjms/microservices-common';
import { User } from '../models/user';

const router = express.Router();

router.get('/internal/users/:id', async (req: Request, res: Response) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    throw new NotFoundError();
  }

  res.send(user);
});

export { router as internalRouter };
