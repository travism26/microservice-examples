# User Service Setup
- Copy some files from auth service just to get started
    - `package.json`, `tsconfig.json`, `Dockerfile`, `.dockerignore`, `src/test/*`, `src/app.ts`, `src/index.ts`
- Update all files that need to be updated.
    - `package.json`, `src/app.ts`, `src/index.ts`
# User Service Routes
Here are some of the routes that I plan on implementing for the user service:

| Route             | Method | Body                                  | Goal                      |
|-------------------|--------|---------------------------------------|---------------------------|
| `/api/user/:id`   | GET    | None                                  | Retrieve the caller's own record |
| `/api/users/:id`  | PUT    | `{ "name": "string", "email": "string" }` | Update an existing user   |
| `/api/users/:id`  | DELETE | None                                  | Delete an existing user   |

# Internal route

The service also listens on port 3001. The ingress does not route to that port, so only services in the cluster can reach it.

| Route                 | Method | Header               | Goal                      |
|-----------------------|--------|----------------------|---------------------------|
| `/internal/users/:id` | GET    | `x-api-key: <key>`   | Retrieve any user record by ID |

Callers send the key in the `x-api-key` header. A missing or wrong key gets a 401. An unknown ID gets a 404.

## Create the key for the internal route

Only user and notifications read the Secret `user-internal-api-key`.

```bash
kubectl create secret generic user-internal-api-key --from-literal=USER_INTERNAL_API_KEY='<choose-a-key>'
```

Replace `<choose-a-key>` with a long random value, for example from `openssl rand -hex 32`. Neither service starts without this Secret.

# Build and push the Docker image
- Build the Docker image
    - `docker build -t $DOCKER_USERNAME/user .`
- Push the Docker image
    - `docker push $DOCKER_USERNAME/user`
