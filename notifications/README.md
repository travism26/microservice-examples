# Notifications service

This service reads sign-up events from Kafka and gets the matching user record from the user service over HTTP. It then logs the welcome message that it would send. It sends nothing yet.

It has no database and no HTTP server.

## Events

It consumes the topic `auth-service.USER_SIGNUP` with the consumer group `notifications-user-created-group`.

- Delivery is at least once. The same event can arrive again after a failure or a restart.
- A new consumer group starts from the beginning of the topic. The first run replays old sign-ups. Deal with this before the service sends real messages, or people who signed up long ago get a welcome message.

## Variables

The service does not start unless all of these are set.

| Variable                | Value                                                      |
|-------------------------|------------------------------------------------------------|
| `KAFKA_BROKER`          | Address of the Kafka broker                                |
| `KAFKA_CLIENT_ID`       | Name of this client in Kafka. The manifest uses the pod name |
| `USER_SERVICE_URL`      | Base URL of the internal port of the user service          |
| `USER_INTERNAL_API_KEY` | Key for the internal route of the user service             |

The pod also has an Istio proxy, which presents the identity `spiffe://cluster.local/ns/default/sa/notifications` to the user service. That service accepts only the identity, and ignores the key.

Create the key with the command in [user/README.md](../user/README.md#create-the-key-for-the-internal-route).

## When the user service does not return a record

- 404: the user service reads the same event and may not have saved the record yet. The service tries again after 1, 2, 4 and 8 seconds. If there is still no record, it logs the user ID and moves on to the next event.
- Any other failure, such as a 403, a 5xx, a timeout or no connection: the service does not commit the event. Kafka delivers it again, and later events in the same partition wait until it succeeds.
- An invalid event is logged and skipped.

## How to test

Run `npm run test:ci`.
