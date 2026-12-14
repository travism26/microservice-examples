import express from 'express';
import 'express-async-errors';
import { errorHandler, NotFoundError } from '@rickjms/microservices-common';
import { requireInternalCaller } from './middlewares/require-internal-caller';
import { internalRouter } from './routes/internal';

const internalApp = express();
internalApp.use(requireInternalCaller);
internalApp.use(internalRouter);

internalApp.all('*', async (req, res) => {
  throw new NotFoundError();
});
internalApp.use(errorHandler);

export { internalApp };
