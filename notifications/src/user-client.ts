interface UserClientOptions {
  baseUrl: string;
  apiKey: string;
}

interface UserRecord {
  id: string;
  email: string;
}

export class UserClient {
  constructor(private options: UserClientOptions) {}

  async findUser(id: string): Promise<UserRecord | null> {
    const { baseUrl, apiKey } = this.options;
    const response = await fetch(`${baseUrl}/internal/users/${id}`, {
      headers: { 'x-api-key': apiKey },
      signal: AbortSignal.timeout(5000),
    }).catch((err) => {
      // fetch throws a TypeError, which kafkajs treats as fatal and does not retry.
      // Its message can also quote the key, so pass on only the code or name.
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
