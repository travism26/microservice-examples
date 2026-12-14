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

The service also listens on port 3001, on localhost only. The Istio proxy in the pod receives the request and passes it on. The ingress does not route to that port, so only pods in the cluster can reach it.

| Route                 | Method | Goal                           |
|-----------------------|--------|--------------------------------|
| `/internal/users/:id` | GET    | Retrieve any user record by ID |

Only the identity `spiffe://cluster.local/ns/default/sa/notifications` can call it. The proxy checks the certificate of the caller against the `AuthorizationPolicy` and `PeerAuthentication` in `infra/k8s/user-depl.yaml`:

- A caller with no identity cannot connect.
- A caller with another identity gets a 403, even with the right key.
- An unknown ID gets a 404.

To accept the key again, delete both policies. `kubectl apply` does not delete them.

```bash
kubectl delete authorizationpolicy/user peerauthentication/user
```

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
