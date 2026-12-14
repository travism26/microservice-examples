import express from 'express';
import 'express-async-errors';
import { errorHandler, NotFoundError } from '@rickjms/microservices-common';
import { requireApiKey } from './middlewares/require-api-key';
import { internalRouter } from './routes/internal';

const internalApp = express();
internalApp.use(requireApiKey);
internalApp.use(internalRouter);

internalApp.all('*', async (req, res) => {
  throw new NotFoundError();
});
internalApp.use(errorHandler);

export { internalApp };
