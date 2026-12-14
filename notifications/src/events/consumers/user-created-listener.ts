import { setTimeout } from 'timers/promises';
import { Kafka } from 'kafkajs';
import {
  Consumer,
  Topics,
  UserCreatedEvent,
} from '@rickjms/microservices-common';
import { UserClient } from '../../user-client';

const parseEvent = (value: Buffer | null): UserCreatedEvent['data'] | null => {
  if (!value) {
    return null;
  }
  try {
    const data = JSON.parse(value.toString());
    const isValid =
      typeof data?.userId === 'string' && /^[0-9a-f]{24}$/i.test(data.userId);
    return isValid ? data : null;
  } catch (err) {
    return null;
  }
};

export class UserCreatedConsumer extends Consumer<UserCreatedEvent> {
  topic: Topics.UserCreated = Topics.UserCreated;

  constructor(
    client: Kafka,
    private userClient: UserClient,
    private retryDelaysMs = [1000, 2000, 4000, 8000]
  ) {
    super(client, 'notifications-user-created-group');
  }

  async listen() {
    // kafkajs restarts the consumer after most errors. After the others it stops for
    // good while the process keeps running, so exit. Kubernetes then restarts the pod.
    this.consumer.on(this.consumer.events.CRASH, ({ payload }) => {
      if (!payload.restart) {
        console.error('Kafka consumer stopped, exiting');
        process.exit(1);
      }
    });

    await this.consumer.subscribe({ topic: this.topic, fromBeginning: true });
    await this.consumer.run({
      eachMessage: async ({ message, heartbeat }) => {
        const data = parseEvent(message.value);
        if (!data) {
          // Throwing here would block the partition on this message forever
          console.error(`Skipped an invalid ${this.topic} event`);
          return;
        }
        // The shared listen() does not await onMessage, so it loses failed events.
        // With await, kafkajs commits the offset only after success.
        await this.onMessage(data, heartbeat);
      },
    });
  }

  async onMessage(
    { userId }: UserCreatedEvent['data'],
    heartbeat = async () => {}
  ) {
    let user = await this.userClient.findUser(userId);

    // The user service consumes the same event, so its record can arrive later
    for (const delayMs of this.retryDelaysMs) {
      if (user) {
        break;
      }
      await setTimeout(delayMs);
      await heartbeat();
      user = await this.userClient.findUser(userId);
    }

    if (!user) {
      console.error(`There is no record for user ${userId}`);
      return;
    }
    console.log(`Would send a welcome message to user ${user.id}`);
  }
}
