# What does this do?

- This service is a `Event-Driven` microservice that listens to events from a Kafka topic.
- This service listens to the `system-events` topic, logs and stores the events in a MongoDB database.

# Break down of all the attributes

- Event ID: A unique identifier for the event.
- Timestamp: The date and time when the event occurred.
- Event Type: A categorization of the event (e.g., user_signup, user_login, security_alert, data_update).
- User ID: The identifier of the user associated with the event, if applicable.
- Username: The username of the user involved in the event, if applicable.
- Source IP: The IP address from which the event originated.
- Event Description: A detailed description of the event.
- Service Name: The name of the microservice where the event occurred.
- Severity Level: The severity of the event (e.g., INFO, WARN, ERROR, CRITICAL).
- Location: The geographical location associated with the event, if applicable.
- Correlation ID: An identifier to correlate this event with other related events.
- Request ID: The identifier of the request that triggered the event.
- Response Status: The status code or result of the event (e.g., success, failure).
- Payload: Any relevant data or payload associated with the event.
- User Agent: Information about the user's device or browser.
- Session ID: The session identifier, if applicable.
- Application Version: The version of the application at the time of the event.
- Additional Metadata: Any other relevant metadata specific to your application or event type.

# Logs (For reference)

1. I send a sign-up request to the auth service. (User: 'test2@test.com')
2. The auth service sends a sign-in event to the event logger.
3. The event logger receives the event and logs it to the console.
4. I send another sign-in request to the auth service. (User: 'test@test.com')
5. The auth service sends sign-in event to the event logger.
6. The event logger receives the event, saves it to the database, and logs it to the console.

```
[auth] User created and JWT generated
[auth] Publishing user created event
[auth] Producer found
[auth] Event published to topic system-events
[eventlogger] Message received: system-events / system-events-group
[eventlogger] SystemEventsConsumer - onMessage() -> Event: event-1721724815015
[eventlogger] Saving event: event-1721724815015
[eventlogger] Event saved successfully
[auth] User signed in and JWT generated
[auth] Publishing user signed in event
[auth] Producer found
[auth] Event published to topic system-events
[eventlogger] Message received: system-events / system-events-group
[eventlogger] SystemEventsConsumer - onMessage() -> Event: event-1721724824749
[eventlogger] Saving event: event-1721724824749
[eventlogger] Event saved successfully
```
