interface UserRecord {
  id: string;
  email: string;
}

export class UserClient {
  constructor(private baseUrl: string) {}

  async findUser(id: string): Promise<UserRecord | null> {
    const response = await fetch(`${this.baseUrl}/internal/users/${id}`, {
      signal: AbortSignal.timeout(5000),
    }).catch((err) => {
      // fetch throws a TypeError, which kafkajs treats as fatal and does not retry
      throw new Error(
        `Request to the user service failed: ${err.cause?.code ?? err.name}`
      );
    });

    if (response.status === 404) {
      return null;
    }
    if (response.status !== 200) {
      throw new Error(`The user service answered with ${response.status}`);
    }
    return (await response.json()) as UserRecord;
  }
}
