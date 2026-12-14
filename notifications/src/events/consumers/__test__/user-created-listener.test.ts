import { randomBytes } from 'crypto';
import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';
import { EachMessagePayload, Kafka } from 'kafkajs';
import { UserClient } from '../../../user-client';
import { UserCreatedConsumer } from '../user-created-listener';

const apiKey = randomBytes(32).toString('hex');
const userId = randomBytes(12).toString('hex');
const email = 'test@test.com';
const retryDelaysMs = [1, 1, 1];
const welcome = `Would send a welcome message to user ${userId}`;

// A local server stands in for the user service. It answers with the next status
// in the list and repeats the last one.
let statuses: number[];
let requests: IncomingMessage[];
let server: Server;

let log: jest.SpyInstance;
let logError: jest.SpyInstance;

beforeEach(async () => {
  requests = [];
  server = createServer((req, res) => {
    requests.push(req);
    const status = statuses.length > 1 ? statuses.shift()! : statuses[0];
    res.statusCode = status;
    res.end(status === 200 ? JSON.stringify({ id: userId, email }) : '');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  log = jest.spyOn(console, 'log').mockImplementation();
  logError = jest.spyOn(console, 'error').mockImplementation();
});

afterEach(async () => {
  jest.restoreAllMocks();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

// Starts the consumer on a fake Kafka client and returns what kafkajs would call
const startConsumer = async () => {
  const kafkaConsumer = {
    events: { CRASH: 'consumer.crash' },
    on: jest.fn(),
    subscribe: jest.fn(),
    run: jest.fn(),
  };
  const client = { consumer: () => kafkaConsumer } as unknown as Kafka;
  const { port } = server.address() as AddressInfo;
  const userClient = new UserClient({
    baseUrl: `http://127.0.0.1:${port}`,
    apiKey,
  });
  await new UserCreatedConsumer(client, userClient, retryDelaysMs).listen();

  const { eachMessage } = kafkaConsumer.run.mock.calls[0][0];
  const heartbeat = jest.fn();
  return {
    heartbeat,
    deliver: (value: string | null): Promise<void> =>
      eachMessage({
        message: { value: value === null ? null : Buffer.from(value) },
        heartbeat,
      } as unknown as EachMessagePayload),
    crash: (restart: boolean) =>
      kafkaConsumer.on.mock.calls[0][1]({ payload: { restart } }),
  };
};

const event = JSON.stringify({ userId, email });

it('logs a welcome for the user without the email or the key', async () => {
  statuses = [200];
  const { deliver } = await startConsumer();

  await deliver(event);

  expect(log).toHaveBeenCalledWith(welcome);
  expect(requests).toHaveLength(1);
  expect(requests[0].url).toEqual(`/internal/users/${userId}`);
  expect(requests[0].headers['x-api-key']).toEqual(apiKey);

  const logged = JSON.stringify([...log.mock.calls, ...logError.mock.calls]);
  expect(logged).not.toContain(email);
  expect(logged).not.toContain(apiKey);
});

it('retries until the user service has the record', async () => {
  statuses = [404, 404, 200];
  const { deliver, heartbeat } = await startConsumer();

  await deliver(event);

  expect(log).toHaveBeenCalledWith(welcome);
  expect(requests).toHaveLength(3);
  expect(heartbeat).toHaveBeenCalledTimes(2);
});

it('gives up when the record never arrives', async () => {
  statuses = [404];
  const { deliver } = await startConsumer();

  await deliver(event);

  expect(log).not.toHaveBeenCalledWith(welcome);
  expect(logError).toHaveBeenCalledWith(
    `There is no record for user ${userId}`
  );
  expect(requests).toHaveLength(retryDelaysMs.length + 1);
});

it.each([401, 500])('rejects when the answer is %i', async (status) => {
  statuses = [status];
  const { deliver } = await startConsumer();

  await expect(deliver(event)).rejects.toThrow(
    `The user service answered with ${status}`
  );
  expect(requests).toHaveLength(1);
});

it('rejects with an error that kafkajs retries when the user service is unreachable', async () => {
  const { deliver } = await startConsumer();
  await new Promise((resolve) => server.close(resolve));

  const err = await deliver(event).catch((err) => err);

  // kafkajs does not retry a TypeError, which is what fetch throws
  expect(err.name).toEqual('Error');
  expect(err.message).toContain('ECONNREFUSED');
});

it('does not put a malformed key in the error', async () => {
  const userClient = new UserClient({
    baseUrl: 'http://127.0.0.1',
    apiKey: `${apiKey}\n${apiKey}`,
  });

  const err = await userClient.findUser(userId).catch((err) => err);

  expect(err).toBeInstanceOf(Error);
  expect(err.stack).not.toContain(apiKey);
});

it.each([
  ['a null value', null],
  ['invalid JSON', '{'],
  ['a JSON null', 'null'],
  ['a missing userId', JSON.stringify({ email })],
  ['a malformed userId', JSON.stringify({ userId: '../users', email })],
])('skips an event with %s', async (_, value) => {
  const { deliver } = await startConsumer();

  await deliver(value);

  expect(requests).toHaveLength(0);
  expect(logError).toHaveBeenCalledWith(
    'Skipped an invalid auth-service.USER_SIGNUP event'
  );
});

it('exits only when kafkajs stops the consumer for good', async () => {
  const exit = jest.spyOn(process, 'exit').mockImplementation();
  const { crash } = await startConsumer();

  crash(true);
  expect(exit).not.toHaveBeenCalled();

  crash(false);
  expect(exit).toHaveBeenCalledWith(1);
});
