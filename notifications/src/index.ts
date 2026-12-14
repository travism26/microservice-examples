import { Kafka } from 'kafkajs';
import { UserCreatedConsumer } from './events/consumers/user-created-listener';
import { UserClient } from './user-client';

const start = async () => {
  console.log('Starting up...');
  if (!process.env.KAFKA_BROKER) {
    throw new Error('KAFKA_BROKER must be defined');
  }
  if (!process.env.KAFKA_CLIENT_ID) {
    throw new Error('KAFKA_CLIENT_ID must be defined');
  }
  if (!process.env.USER_SERVICE_URL) {
    throw new Error('USER_SERVICE_URL must be defined');
  }
  if (!process.env.USER_INTERNAL_API_KEY) {
    throw new Error('USER_INTERNAL_API_KEY must be defined');
  }

  const kafka = new Kafka({
    clientId: process.env.KAFKA_CLIENT_ID,
    brokers: [process.env.KAFKA_BROKER],
  });
  const userClient = new UserClient({
    baseUrl: process.env.USER_SERVICE_URL,
    apiKey: process.env.USER_INTERNAL_API_KEY,
  });
  const userCreatedConsumer = new UserCreatedConsumer(kafka, userClient);
  await userCreatedConsumer.connect();
  await userCreatedConsumer.listen();
  console.log('Notifications service is running...');

  // Graceful shutdown
  const shutdown = async () => {
    await userCreatedConsumer.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', async () => {
    console.log('SIGINT received, shutting down gracefully');
    await shutdown();
  });
  process.on('SIGTERM', async () => {
    console.log('SIGTERM received, shutting down gracefully');
    await shutdown();
  });
};

start().catch((err) => {
  // ts-node-dev keeps running after an uncaught error, so exit explicitly.
  // Kubernetes then restarts the pod.
  console.error('Error starting up:', err);
  process.exit(1);
});
