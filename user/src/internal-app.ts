import express from 'express';
import 'express-async-errors';
import { errorHandler, NotFoundError } from '@rickjms/microservices-common';
import { internalRouter } from './routes/internal';

// This app does not check its caller. The AuthorizationPolicy in
// infra/k8s/user-depl.yaml does, in the Istio proxy.
const internalApp = express();
internalApp.use(internalRouter);

internalApp.all('*', async (req, res) => {
  throw new NotFoundError();
});
internalApp.use(errorHandler);

export { internalApp };
