# Static secret inventory before the SPIFFE migration

Read at `v1.0-handwritten` (`c6ca158`) for [issue #1](https://github.com/travism26/microservice-examples/issues/1). This document covers discovery. It follows step A of Track 2 in the [roadmap](https://github.com/travism26/harness-lab/blob/ea3ea2a8f300a1453ce48a949295f3933ac229a8/docs/research/secrets-to-svid-roadmap/roadmap.md) and the verdict rules in [R2](https://github.com/travism26/harness-lab/blob/ea3ea2a8f300a1453ce48a949295f3933ac229a8/docs/research/secrets-to-svid-roadmap/02-discovery-and-inventory.md).

Some items were fixed after that tag. Their text starts with **Fixed** and keeps the original finding. Line numbers in the tables and the text refer to `v1.0-handwritten`. Line numbers in the [check map](#map-from-check-output-to-rows) refer to the current files. S8, N13 and N14 belong to the notifications service, which was added after `v1.1-hardened`. Their rows name current files without line numbers.

## Summary

- **No workload authenticates to another with a static secret.** notifications used to send `USER_INTERNAL_API_KEY` (S8) to user. Istio now gives notifications an SVID, user accepts only that identity on port 3001, and the key is gone. The key was added on purpose, so that the migration had a live secret to retire. At `v1.0-handwritten` no such secret existed. The Kafka credential was defined and injected, but nothing checked it, and it is now deleted.
- **The JWT signing key is not workload identity, and it stays a secret.** An SVID proves which workload is calling. The JWT proves which person is signed in. At `v1.0-handwritten`, three services shared the key `JWT_KEY`. Now only auth holds a signing key, `JWT_PRIVATE_KEY`.
- **The rest of the migration adds identity to open links.** The Redis and the Mongo of user accept only the identity of user (N1 and N4). The Mongo of eventlogger accepts only the identity of eventlogger (N5). The Mongo of auth accepts only the identity of auth (N3). Only the identity of prometheus can read `/metrics` on auth (N2). Only auth, user, eventlogger, notifications and kafka-ui can reach port 9092 of Kafka (N6 to N9 and N14). Port 3000 of auth, user and client accepts only the identity of ingress-nginx (N11), plus prometheus on `/metrics` of auth. On auth, ingress-nginx can reach only `/api/auth/*`. client calls ingress-nginx over mTLS as `sa/client` (N12), but port 80 still accepts any caller, because it serves browsers. The [links between workloads](#unauthenticated-links-between-workloads) are the rest of the work list.
- **Eight pairs are done.** The seventh converted the five Kafka links at once, with proxies on the brokers and one policy on port 9092. The eighth gave ingress-nginx and client proxies, and put a policy on port 3000 of auth, user and client. See the [first pair](#recommended-first-pair-notifications-to-user), the [second pair](#second-pair-user-to-user-redis), the [third pair](#third-pair-user-to-user-mongo), the [fourth pair](#fourth-pair-eventlogger-to-eventlogger-mongo), the [fifth pair](#fifth-pair-prometheus-to-auth), the [sixth pair](#sixth-pair-auth-to-auth-mongo), the [Kafka links](#seventh-pair-the-kafka-links), the [ingress links](#eighth-pair-the-ingress-links), and [what comes next](#why-the-other-links-come-later).

## How to rerun the check

Run these commands from the repo root. The script needs Node and Git, and no packages.

```sh
node docs/spiffe-migration/find-secret-refs.mjs            # list references in tracked files
node docs/spiffe-migration/find-secret-refs.mjs --check    # fail if a reference is missing from the map below
node docs/spiffe-migration/find-secret-refs.mjs --local    # list references in untracked and ignored files
```

The committed output is [`secret-refs.txt`](secret-refs.txt). The script prints names and never values. It skips `package-lock.json` files and this folder. It does not read Git history or a running cluster.

## Secrets in use

Paths under `infra/k8s` are applied by `skaffold dev` (`skaffold.yaml:3-5`). Paths directly under `infra/kafka` are applied by `kubectl apply -f infra/kafka/` (`README.md`, "How to run locally").

| ID | Name | Defined at | Consumers and how | Purpose | SPIFFE verdict | Evidence |
|---|---|---|---|---|---|---|
| S1 | `JWT_KEY` in Secret `jwt-secret` | Created by hand. The command and a sample value are at `README.md:45` and `auth/README.md:35`. | **auth** signs at `auth/src/routes/signin.ts:56-59` and `signup.ts:37-41`, and verifies in `current-user.ts:7`. **user** verifies through `currentUser` (`user/src/app.ts:24`). **eventlogger** requires it at startup (`eventlogger/src/index.ts:8`) and mounts `currentUser` (`app.ts:22`), but serves no route. All three read env `JWT_KEY` from `secretKeyRef`: `auth-depl.yaml:19-23`, `user-depl.yaml:19-23`, `eventlogger-depl.yaml:23-27`. | End-user authentication: JWT signing and verification | **Fixed: the shared key is gone.** auth signs with `JWT_PRIVATE_KEY` from Secret `jwt-private-key`, which no other workload reads. auth and user verify with `JWT_PUBLIC_KEY` from ConfigMap `jwt-public-key`. eventlogger has no key. The verdict is unchanged for the private key: it stays a secret. It is a signing key, and R2 rules out signing keys. | Check output. `jwt.verify` reads `JWT_KEY` in the locked `@rickjms/microservices-common` builds 1.0.7, 1.0.11, and 1.0.12. |
| S2 | `my-kafka-user-secret`, inline copy | `infra/kafka/kafka-deployment.yaml:107-115` | **kafka-ui** reads it as `KAFKA_CLUSTERS_0_USERNAME` and `KAFKA_CLUSTERS_0_PASSWORD` (`infra/kafka/kafka-ui.yaml:30-41`). The value has no effect. See [Kafka credential](#the-kafka-credential-authenticates-nothing). | Broker credential, injected but not effective | **Fixed.** The Secret and the three kafka-ui variables are deleted. The original verdict was conditional. A broker can accept an SVID only after its certificate is mapped to a Kafka principal. See [why not Kafka first](#why-the-other-links-come-later). | Check output, Strimzi 0.43.0 and kafka-ui source |
| S3 | `my-kafka-user-secret`, second copy with different values | `infra/kafka/kafka-resources/kafka-secrets.yaml:1-9`. Comments at lines 13 and 14 hold the plaintext. | None through the documented steps. `kubectl apply -f infra/kafka/` does not recurse into `kafka-resources/`. Applied by hand, it overwrites S2. | Broker credential, inactive duplicate | **Fixed.** The file is deleted. The original verdict was conditional, as S2. | Check output. The username and password values look swapped when compared with the comments. |
| S4 | SCRAM password for `KafkaUser` `my-kafka-user` | `infra/kafka/kafka-deployment.yaml:69-105`, for the TLS listener at lines 15-20 | None. No client uses port 9093. | Broker credential, declared but never created | **Fixed.** The `KafkaUser` and the listener on port 9093 are deleted. The original verdict was conditional, as S2. | Check output and Strimzi 0.43.0 source |
| S5 | `KAFKA_USER` and `KAFKA_PASSWORD` env blocks | Commented out: `auth-depl.yaml:32-41`, `eventlogger-depl.yaml:32-41`, `user-depl.yaml:34-43` | None. No code reads either variable. | Broker credential, commented out | **Fixed.** The blocks are deleted. The original verdict was conditional, as S2. | Check output |
| S6 | Grafana `admin_user` and `admin_password` | `infra/k8s/grafana-depl.yaml:15-16`, in a ConfigMap and not in a Secret | **grafana** reads a mounted `grafana.ini` (`grafana-depl.yaml:46-48`). People sign in at NodePort 30008. | Admin UI login | **Fixed.** The login is now in Secret `grafana-admin-secret`, which you create by hand with the command in the README. Grafana reads it through `GF_SECURITY_ADMIN_USER` and `GF_SECURITY_ADMIN_PASSWORD`. Anonymous access, which was on (`:18-19`), is off. The verdict is unchanged: it stays a secret, because a person signs in and not a workload. | Check output |
| S7 | `JWT_KEY` test value | `auth/src/test/setup.ts:37`, `user/src/test/setup.ts:30`, `eventlogger/src/test/setup.ts:35` | Jest suites only. The user and eventlogger suites sign their own tokens at `user/src/test/setup.ts:64` and `eventlogger/src/test/setup.ts:69`. | End-user authentication in tests | **Fixed.** The auth and user suites create a new key pair on each run, and eventlogger signs nothing. The original verdict was "stays a secret", as S1. | Check output |
| S8 | `USER_INTERNAL_API_KEY` in Secret `user-internal-api-key` | Was created by hand with a command in `user/README.md`. | **notifications** sent it in the `x-api-key` header, and **user** checked it on port 3001. Both read it from `secretKeyRef`. | Service-to-service authentication | **Fixed: replaced by an SVID and deleted.** The proxy of user checks the identity of notifications (`infra/k8s/user-depl.yaml`). The original verdict was replaceable, because the key only proved which workload was calling. A cluster that ran the older manifests keeps the Secret. Remove it by hand with `kubectl delete secret user-internal-api-key`. | The check output has no S8 reference. See [the results](#results-of-the-first-pair). |

### What sharing `JWT_KEY` allows

**Fixed.** auth signs with a P-256 private key (ES256), and the other services get only the public key. `currentUser` in `@rickjms/microservices-common` 2.0.0 accepts only ES256, so it rejects a token that someone signs with the old shared key or with the public key text. A cluster that ran the older manifests keeps the old Secret. Remove it by hand with `kubectl delete secret jwt-secret`.

The library version is 2.0.0 and not 1.0.15 because the images ignore the lockfiles. A rebuild of `v1.0-handwritten` installs the newest 1.x version, and that code still needs `JWT_KEY`.

The rest of this section is the original finding.

`JWT_KEY` is symmetric, so every service that can verify a token can also mint one. user and eventlogger can each create a valid session for any person. The user and eventlogger test suites already do it with `jwt.sign`.

Two facts raise the impact. **Fixed:** tokens and the session cookie now expire after eight hours. At the tag, tokens carry no expiry, because neither `jwt.sign` call sets `expiresIn`. The session cookie is unsigned (`signed: false` in each `app.ts`), so the JWT is its only protection.

The follow-up can decide whether auth should sign with a private key and share only the public key. eventlogger can drop the key, because it serves no route.

### The Kafka credential authenticates nothing

**Fixed.** S2 to S5 are deleted, and only the plaintext listener on port 9092 remains. `kubectl apply` does not delete old objects, so a cluster that ran the older manifests keeps them. Remove them by hand:

```sh
kubectl delete kafkauser my-kafka-user
kubectl delete secret my-kafka-user-secret
```

The rest of this section is the original finding.

The issue lists `my-kafka-user-secret` as the credential of SCRAM user `my-kafka-user`. The manifests do not connect the two:

1. Strimzi writes a generated password to a Secret with the same name as the `KafkaUser`, here `my-kafka-user`. It uses your own password only when the `KafkaUser` references a Secret ([Strimzi 0.43.0 client authentication](https://github.com/strimzi/strimzi-kafka-operator/blob/0.43.0/documentation/modules/security/con-securing-client-authentication.adoc)). This `KafkaUser` has no such reference.
2. The `KafkaUser` declares `simple` ACLs, but the `Kafka` resource does not enable authorization. Strimzi 0.43.0 rejects that combination ([`KafkaUserModel.java:134`](https://github.com/strimzi/strimzi-kafka-operator/blob/0.43.0/user-operator/src/main/java/io/strimzi/operator/user/model/KafkaUserModel.java#L134)). The SCRAM user is therefore never created.
3. Every client connects to port 9092, which has no TLS and no authentication (`kafka-deployment.yaml:11-14`).
4. kafka-ui has no `authentication`, `username`, or `password` property on a cluster ([`ClustersProperties.java`](https://github.com/provectus/kafka-ui/blob/master/kafka-ui-api/src/main/java/com/provectus/kafka/ui/config/ClustersProperties.java)).

The ACLs would not fit the code either. They name `systems-topic` and `systems-group`. The code uses `system-events`, `auth-service.USER_SIGNUP`, `system-events-group`, and `user-created-consumer-group`.

These points come from source code and manifests. Point 2 was later confirmed on a test cluster with Strimzi 0.44.0. The operator set the `KafkaUser` to `NotReady` with the message `Simple authorization ACL rules are configured but not supported in the Kafka cluster configuration`, and it created no `my-kafka-user` Secret.

## Unused, historical, and local credentials

The Kong and Traefik folders are marked as not working, and no documented command applies them.

| ID | Name | Defined at | Consumers and how | Purpose | SPIFFE verdict | Evidence |
|---|---|---|---|---|---|---|
| U1 | Kong cluster certificate and key, Secret `kong-cluster-cert` | Commands at `kong_hybrid-notworking/README.md:20-21` | Kong control plane and data plane, as mounted files: `values-cp.yaml:10,17-18` and `values-dp.yaml:10,23-25` | Service-to-service authentication. Unused. | **Replaceable** in principle, because it only proves which Kong node is calling. Delete it with the folder. | Check output |
| U2 | Kong license, Secret `kong-enterprise-license` | Command at `kong_hybrid-notworking/README.md:17` | Kong, through `license_secret`: `values-cp.yaml:35` and `values-dp.yaml:30` | Vendor license. Unused. The sample value is an empty object. | **Stays a secret.** It does not identify a workload. | Check output |
| U3 | Kong Postgres user and password, two copies | `values-cp.yaml:24-25` and `values-cp.yaml:69` | Kong control plane through `env`, and the bundled Postgres chart | Datastore credential. Unused. | **Conditional.** PostgreSQL matches the certificate Common Name, and a SPIFFE ID is in the URI SAN (R2). | Check output |
| U4 | Kong Manager password | `values-cp.yaml:30` | Kong control plane through `env`. Kong Manager is disabled (`values-cp.yaml:55-56`). | Admin UI login. Unused. | **Stays a secret.** A person signs in. | Check output |
| U5 | Kong cluster key in Git history | Added in `d6f79e9` and deleted in `8f9f6d2`, at `infra/k8s/kong_gateway/tls.key` | None | Service-to-service authentication. Unused and public. | **Replaceable**, as U1. Treat the key as compromised and never reuse it. | `git log --all -- '*.key'` |
| U6 | Traefik access to every Secret | `infra/traefik_NOTWORKING/NOT_WORKING/00-role.yaml:11` | ServiceAccount `traefik-account` through a ClusterRole | A permission, not a secret. Unused. | Not applicable. If applied, it can read S1 and S2. | Check output |
| U7 | Local files that Git ignores: `auth/.env` and `kong_hybrid-notworking/tls.key` | Not tracked. Present on one development machine. | No code loads `auth/.env`. The key is a newer pair than U5. | Local development copies of S1, a Mongo URI, and U1 | Follow the verdict of each original. Delete the files when they are not needed. | `--local` mode |

Kong paths in this table are relative to `infra/kong_gateway(NOT_WORKING)/`.

## Unauthenticated links between workloads

Each link below accepts any caller that can reach the port, except twelve. N1 and N4 accept only the identity of user, N3 accepts only the identity of auth, N5 accepts only the identity of eventlogger, N11 accepts only the identity of ingress-nginx, and N13 accepts only the identity of notifications. N6 to N9 and N14 share port 9092, which accepts only the identities of auth, user, eventlogger, notifications and kafka-ui. On N2, only the identity of prometheus can read `/metrics`. N12 crosses over mTLS, but port 80 of ingress-nginx still accepts any caller. No NetworkPolicy exists in the repo.

| Link | Caller to receiver | Port | What crosses it | Evidence |
|---|---|---|---|---|
| N1 | user to user-redis | 6379 | Cached user records. **Fixed:** they cross over mTLS, and only the identity of user can connect. See [the results](#results-of-the-second-pair). | `user/src/redis-client.ts:11-13`, `user/src/routes/index.ts:16,69`, and the policies in `infra/k8s/user-redis-depl.yaml` |
| N2 | prometheus to auth | 3000, `/metrics` | Process and login metrics. **Fixed:** they cross over mTLS, and only the identity of prometheus can read them. See [the results](#results-of-the-fifth-pair). | `infra/k8s/prometheus-depl.yaml:13-16`, `auth/src/routes/metrics.ts:34`, and the policies in `infra/k8s/auth-depl.yaml` |
| N3 | auth to auth-mongo | 27017 | Accounts and password hashes. **Fixed:** they cross over mTLS, and only the identity of auth can connect. See [the results](#results-of-the-sixth-pair). | `infra/k8s/auth-depl.yaml:24-25`, `auth/src/index.ts:49`, and the policies in `infra/k8s/auth-mongo-depl.yaml` |
| N4 | user to user-mongo | 27017 | User records. **Fixed:** they cross over mTLS, and only the identity of user can connect. See [the results](#results-of-the-third-pair). | `infra/k8s/user-depl.yaml:24-25`, `user/src/index.ts:33`, and the policies in `infra/k8s/user-mongo-depl.yaml` |
| N5 | eventlogger to eventlogger-mongo | 27017 | Event log. **Fixed:** it crosses over mTLS, and only the identity of eventlogger can connect. See [the results](#results-of-the-fourth-pair). | `infra/k8s/eventlogger-depl.yaml:28-29`, `eventlogger/src/index.ts:46`, and the policies in `infra/k8s/eventlogger-mongo-depl.yaml` |
| N6 | auth to Kafka, producer | 9092 | `system-events` and `auth-service.USER_SIGNUP`. **Fixed:** they cross over mTLS, and only five identities can reach port 9092. See [the results](#results-of-the-kafka-links). | `auth/src/index.ts:26-34`, `auth/src/routes/signup.ts:57,74`, `signin.ts:73`, and the policies in `infra/kafka/kafka-deployment.yaml` |
| N7 | user to Kafka, consumer | 9092 | `auth-service.USER_SIGNUP`. **Fixed:** it crosses over mTLS, and only five identities can reach port 9092. See [the results](#results-of-the-kafka-links). | `user/src/index.ts:24-32`, and the policies in `infra/kafka/kafka-deployment.yaml` |
| N8 | eventlogger to Kafka, consumer | 9092 | `system-events`. **Fixed:** it crosses over mTLS, and only five identities can reach port 9092. See [the results](#results-of-the-kafka-links). | `eventlogger/src/index.ts:35-43`, and the policies in `infra/kafka/kafka-deployment.yaml` |
| N9 | kafka-ui to Kafka | 9092 | All topics, read and write. **Fixed:** they cross over mTLS, and only five identities can reach port 9092. See [the results](#results-of-the-kafka-links). kafka-ui runs as its own service account, `kafka-ui`. | `infra/kafka/kafka-ui.yaml:26-27`, and the policies in `infra/kafka/kafka-deployment.yaml` |
| N10 | kafka-ui to ZooKeeper, configured | 2181 | Nothing. **Fixed: the setting is deleted.** The jar of `provectuslabs/kafka-ui:v0.7.2` has no ZooKeeper client and no ZooKeeper property. On a k3s test cluster, kafka-ui held no connection to port 2181, and the only clients of ZooKeeper were the three brokers. Without the setting, kafka-ui still showed the cluster online with 3 brokers and the same topics. | `infra/kafka/kafka-ui.yaml:28-29` at `v1.0-handwritten` |
| N11 | ingress-nginx to auth, user, and client | 3000 | All browser traffic. **Fixed:** it crosses over mTLS, and only the identity of ingress-nginx can reach port 3000. On auth, ingress-nginx can reach only `/api/auth/*`, and `/metrics` stays with prometheus. See [the results](#results-of-the-ingress-links). | `infra/k8s/ingress-srv.yaml:13-33`, and the policies in `infra/k8s/auth-depl.yaml`, `user-depl.yaml` and `client-depl.yaml` |
| N12 | client to ingress-nginx, during server rendering | 80 | The browser's request headers, with the session cookie. **Fixed:** they cross over mTLS, and the proxy of ingress-nginx counts them as `sa/client`. Other callers are not refused, because port 80 serves browsers, which have no identity. See [the results](#results-of-the-ingress-links). | `client/api/build-client.js:11-15`, `client/pages/_app.js:16`, and `infra/k8s/ingress-srv.yaml` |
| N13 | notifications to user | 3001, `/internal/users/:id` | User records, over mTLS. At first they crossed in plaintext, with the API key S8. | `notifications/src/user-client.ts`, `user/src/internal-app.ts`, and the policies in `infra/k8s/user-depl.yaml` |
| N14 | notifications to Kafka, consumer | 9092 | `auth-service.USER_SIGNUP`. **Fixed:** it crosses over mTLS, and only five identities can reach port 9092. See [the results](#results-of-the-kafka-links). | `notifications/src/events/consumers/user-created-listener.ts`, and the policies in `infra/kafka/kafka-deployment.yaml` |

**N13 is the only direct HTTP call between services.** auth, user, and eventlogger never call each other. auth reaches user, eventlogger, and notifications only through Kafka.

The ingress routes only to port 3000, so it cannot reach port 3001. A path rule alone would not be enough. On a k3s test cluster, ingress-nginx sent `/internal/users/..%2f..%2fapi%2fuser%2f<id>` to port 3000 of user, because it matches the decoded path and forwards the original one.

user trusts any message on `auth-service.USER_SIGNUP`. Anyone who can reach port 9092 can create user records. Now only five identities can reach port 9092, but any of them can still write the topic. Only Kafka ACLs could stop that. kafka-ui is also a way in. It has no login and no read-only mode, so any pod that reaches the Service `kafka-ui`, and anyone who reaches NodePort 30007, can produce to the topic through its API. That was not tested. A comment at `user/src/events/consumers/user-created-listener.ts:26-30` lists a check of the source service as future work.

**One bad message on that topic also stops user.** This was seen on a k3s test cluster, and the code is the same at `v1.1-hardened`:

- An event without an email fails validation in `onMessage`. Nothing awaits that handler, so the process exits. `ts-node-dev` keeps the container alive, so the pod shows `Running` but refuses connections until someone restarts it.
- A message that is not JSON stops the Kafka consumer for good. The routes still answer, but no new user records are created. A restart does not help, because the consumer reads the same message again.

NodePorts let people reach Grafana (30008), kafka-ui (30007), and Prometheus (30090). `infra/dev/auth-dev-srv.yaml` adds auth (31515) when it is applied by hand. These are not workload links.

## Recommended first pair: notifications to user

**Done** with Istio sidecars. The rest of this section is the plan that was followed. The [results](#results-of-the-first-pair) are below.

The pair used the static API key S8.

Evidence for this pair:

- **It holds the only live workload secret.** This pair can rehearse every stage: accept both, disable the key, and delete it.
- **It has one caller and its own port.** Only notifications calls port 3001. Browser traffic and `/metrics` do not use it, and no kubelet probe does. You can require an identity on the whole port without a rule for each path.
- **The data is worth protecting.** The route returns any user record by ID.
- **A failure does not reach people.** Sign-up, sign-in, and the routes on port 3000 do not depend on it. When user refuses a request or is down, notifications does not commit the event, and Kafka delivers it again. On a k3s test cluster, a sign-up that arrived while user was down was handled after user came back.

### How to tell that the first pair worked

1. Before the change, sign up. notifications logs `Would send a welcome message to user <id>`. Call the route from another pod with the right key, a wrong key, and no key. Expect 200, 401, and 401.
2. While user accepts both, log which method each request used, without the key. Wait until every request uses the SVID.
3. Disable the key. Send the right key from a pod with no identity. It returns 200 today and must fail afterward.
4. Repeat step 3 from a pod that has a valid but different identity. It must also fail.
5. Delete the Secret, its two `secretKeyRef` entries, and the code that reads it. Sign up again and repeat the check in step 1. The check output must list no S8 reference.
6. Roll back once, and write down the time that the rollback took.

### Risks of the first pair

- **A valid SVID is not permission.** The rule on port 3001 must name the identity of notifications, or any workload with an SVID can read every user record.
- **notifications stops its queue on a refused request.** Later sign-ups in the same partition wait. Watch the lag of the group `notifications-user-created-group` during the change.
- **The pair does not protect the event.** Anyone who can reach port 9092 can still make notifications read a record.

### Results of the first pair

Measured on a throwaway k3s v1.32.13 cluster with Istio 1.31.5, Strimzi 0.44.0 and ingress-nginx 1.15.1. Each cell is the answer from port 3001 of user.

| Caller | Before | Stage `both` | Stage `disabled` | Stage `deleted` |
|---|---|---|---|---|
| notifications | 200 by key | 200 by SVID | 200 by SVID | 200 by SVID |
| Pod with no identity, right key | 200 | 200 | refused | refused |
| Pod with another identity, right key | 200 | 200 | 403 | 403 |
| Pod with no identity, forged `x-forwarded-client-cert` header | 401 | 401 | refused | refused |

- At every stage, sign-up, sign-in and `GET /api/user/:id` worked through the ingress, and notifications handled the event.
- **The rollback of stage `disabled` took 0.2 seconds**, measured three times from the command to the first 200. It deleted the `AuthorizationPolicy` and the `PeerAuthentication` named `user`. Do not do that now. The key is gone, so it would open port 3001 to every pod. See [how to go back to the key](#how-to-go-back-to-the-key).
- The route fails closed. With no proxy in the user pod, port 3001 refused every caller, because the app listens on localhost only.
- istiod used 57 MiB, and each proxy used 30 to 40 MiB.

### How to go back to the key

Keep this order. The policies protect the route until the last step.

1. Create the Secret `user-internal-api-key` again. The older pods do not start without it.
2. Revert the commit `Delete the API key between notifications and user`, and deploy. user and notifications are now at stage `disabled`.
3. Delete the policies with `kubectl delete authorizationpolicy/user peerauthentication/user`. `kubectl apply` of older manifests does not delete them.

## Second pair: user to user-redis

**Done** with Istio sidecars. The rest of this section is the plan that was followed, then the [results](#results-of-the-second-pair).

At the start, the pair had no credential. `new Redis({ host })` passes no password and no TLS, and the `redis` container sets no password.

Evidence for this pair:

- **It has one caller.** `user/src/redis-client.ts` holds the only Redis client in the repo, and only `user-depl.yaml` sets `REDIS_HOST`.
- **The receiver serves nothing else.** No ingress, NodePort, or kubelet probe uses port 6379. You can refuse every other caller without an exception.
- **The data is worth protecting.** `GET /api/user/:id` returns a cached record without a check against Mongo (`user/src/routes/index.ts:69-73`). Today any pod can read those records or plant a false one.
- **The data is disposable.** Redis is a cache with a one-hour expiry, so a restart loses nothing.
- **A failure stays on one route.** Only `GET /api/user/:id` uses Redis, and the client UI does not call it.

### How to tell that it worked

1. Before the change, run `CLIENT LIST` on Redis under normal use. Confirm that user is the only client.
2. Sign up, then request `GET /api/user/:id` twice with your own ID. The second request logs `Cache hit: returning user data from Redis`.
3. Run `redis-cli -h user-redis-srv ping` from a pod with no identity. It returns `PONG` today and must fail afterward.
4. Repeat step 3 from a pod that has a valid but different identity. It must also fail.
5. Roll back, repeat step 2, and write down the time that the rollback took.

### Risks

- **Fixed: every app pod ran as the `default` ServiceAccount.** No active manifest set `serviceAccountName`. With Istio's built-in identity, all pods would have shared one SPIFFE ID, so step 4 could not fail. Each workload in `infra/k8s` now has its own ServiceAccount, named after its `app` label, and mounts no API token. kafka-ui in `infra/kafka` still runs as `default`.
- **This pair does not rehearse secret retirement.** With no secret, the pair skips the `both`, disabled, and deleted stages. The first pair rehearses them.
- **A refused connection breaks the route, not only the cache.** The handler awaits Redis with no fallback to Mongo. ioredis retries a command 20 times by default before it fails.
- **Fixed: user needed a working Kafka before it connected to Mongo.** Both calls shared one `try` block (`user/src/index.ts:22-45`), and a failure left the service running without a database. auth, user, and eventlogger now exit when Mongo is unreachable at startup, so Kubernetes restarts the pod. user and eventlogger connect to Mongo first, and they also exit when Kafka is unreachable. Expect restarts, not errors on the route, if a policy blocks either link when the pod starts.
- **Fixed: the README installed Strimzi without a version.** It now installs 0.44.0, the newest version that runs these manifests. Strimzi 0.45.0 removed Kafka 3.7.0, 0.46.0 removed ZooKeeper support, and 1.0.0 removed the `v1beta2` API ([changelog](https://github.com/strimzi/strimzi-kafka-operator/blob/main/CHANGELOG.md), [Kafka versions in 0.44.0](https://github.com/strimzi/strimzi-kafka-operator/blob/0.44.0/kafka-versions.yaml)). An earlier version of this document said "0.45 or earlier", which was wrong.
- **Fixed: the `redis` image had no tag.** It is now `redis:8.12.2`. The publisher can rebuild a tag, so compare the digest before and after the pilot. On 2026-12-14 the tag pointed to `sha256:e490f9a6ba3361161b216cfd6f2fc4126c6e41d63b4c3611fb36dd3f14757030`. The mongo, Grafana, Prometheus, and kafka-ui images now have version tags too. mongo stays on 7.0, the newest server that [Mongoose 7 lists as compatible](https://github.com/Automattic/mongoose/blob/7.x/docs/compatibility.md).

### Results of the second pair

Measured on a throwaway k3s v1.32.13 cluster with Istio 1.31.5 and `redis:8.12.2`. Each cell is the answer to `redis-cli ping` through `user-redis-srv`.

| Caller | Before | Stage `proxy` | Stage `allow only user` |
|---|---|---|---|
| user | allowed, plaintext | allowed, mTLS | allowed, mTLS |
| Pod with no identity | `PONG` | `PONG` | connection closed |
| Pod with another identity | `PONG` | `PONG` | connection closed |

- Before the change, `CLIENT LIST` showed one client, an `ioredis` connection from the IP of the user pod.
- At every stage, sign-up, sign-in, the notifications event, and the rules on port 3001 worked. The second `GET /api/user/:id` logged the cache hit.
- **The port fails closed.** Redis listens on `127.0.0.1` only. With no proxy in the Redis pod, every caller was refused, including user. `GET /api/user/:id` then returned 400 after ioredis used its 20 retries, and user recovered without a restart when the proxy came back.
- **The `AuthorizationPolicy` is the control that matters.** It refused both outside callers without the `PeerAuthentication`, because a plaintext caller has no identity to match. Without the `AuthorizationPolicy`, any pod with an identity got `PONG`.
- **`CLIENT LIST` no longer identifies callers.** Redis sees only its own proxy, at `127.0.0.1`. Use `istio_tcp_connections_opened_total` from the Redis proxy, which names the identity of each caller. It lags the connection by a few seconds.
- The proxy of Redis used about 30 MiB.

### How to roll back the second pair

This pair has no credential, so each rollback lets every pod read and write the cache again. Times are from the command to the first `PONG` for a pod with no identity. Each range covers three runs. `GET /api/user/:id` returned 200 throughout.

- **To open the port, 0.2 to 0.3 seconds:** run `kubectl delete authorizationpolicy/user-redis peerauthentication/user-redis`. Redis keeps its proxy and its localhost address.
- **To go back to stage `proxy`, 4.5 to 4.9 seconds:**
  1. Revert the commit `Allow only user to reach its Redis, and refuse plaintext`.
  2. Apply `infra/k8s/user-redis-depl.yaml` and wait for the rollout. If you delete the `Sidecar` first, nothing can reach the old Redis pod.
  3. Run `kubectl delete sidecar/user-redis authorizationpolicy/user-redis peerauthentication/user-redis`. `kubectl apply` of older manifests does not delete them.

The second rollback replaces the Redis pod, so it empties the cache.

## Third pair: user to user-mongo

**Done** with Istio sidecars. The rest of this section is the plan that was followed, then the [results](#results-of-the-third-pair).

This is link N4. At the start, it had no credential. Mongoose connects to `mongodb://user-mongo-srv:27017/user` with no password and no TLS.

Evidence for this pair:

- **It needs one new proxy.** user already has a proxy and an identity. The other Mongo links each need two.
- **It repeats a proven method.** Mongo is plain TCP with one caller in the repo and its own port, as Redis was.
- **The data is worth protecting.** Mongo holds the records that the Redis cache copied. Before the change, any pod could read or change them.

**Decision: accept the loss of the records.** `user-mongo-depl.yaml` has no volume, so each rollout that replaces the pod erases every user record. On the test cluster, a restart of the Deployment took the count from 11 to 0. Accounts in auth-mongo survive, but their user records do not come back, because the sign-up events were already consumed. That loss is acceptable on a development cluster, so this pair adds no volume. After each rollout, sign up with a new account to test. Add a volume before you apply this pair to a cluster whose records you need.

### Results of the third pair

Measured on a throwaway k3s v1.32.13 cluster with Istio 1.31.5 and `mongo:7.0.50`. Each cell is the answer to `mongosh` with a `ping` and a count of `user.users`, through the Service and straight to the pod IP.

| Caller | Before | Stage `proxy` | Stage `allow only user` |
|---|---|---|---|
| user | allowed, plaintext | allowed, mTLS | allowed, mTLS |
| Pod with no identity | ping and read | ping and read | connection reset |
| Pod with another identity | ping and read | ping and read | connection closed through the Service, reset at the pod IP |

- Before the change, `db.currentOp({$all: true})` showed one client from outside the pod. It had three `nodejs|Mongoose` connections from the IP of the user pod.
- At every stage, sign-up, sign-in, the notifications event, the rules on port 3001, and the rules on Redis worked. The first `GET /api/user/:id` read Mongo, and the second logged the cache hit.
- **`mongod --bind_ip 127.0.0.1` works with the `mongo:7.0.50` entrypoint.** The entrypoint adds `--bind_ip_all` only when the arguments have no bind option. mongod logged that it listens on `127.0.0.1` and on its Unix socket.
- **The port fails closed.** With no proxy in the Mongo pod, every caller was refused, including user. A pod with no identity got `ECONNREFUSED`. user returned 400 for a record that was not in the cache, after the 30-second server selection timeout of the driver. user did not restart, and it reached Mongo again when the proxy came back.
- **user connects at startup through the policies.** After a restart at stage `allow only user`, user logged `Connected to MongoDB` 21 ms after `Starting up...`, with no restarts. For the next 26 seconds the routes returned 503, because the Kafka consumer of user was joining its group.
- **`db.currentOp` no longer identifies callers.** Mongo sees only its own proxy, at `127.0.0.6` in stage `proxy` and at `127.0.0.1` after the `Sidecar`. Use `istio_tcp_connections_opened_total` from the Mongo proxy. It counted the connections of user as `spiffe://cluster.local/ns/default/sa/user` with `mutual_tls`.
- Each rollout that replaced the Mongo pod erased the user records, as expected.
- The proxy of Mongo used about 35 MiB. On 2026-12-14 the tag `mongo:7.0.50` pointed to `sha256:3210401160ca092340cc794e2c26a428032b9b7b17cefc96a7e347d894bb1e02`.

### How to roll back the third pair

This pair has no credential, so each rollback lets every pod read and change the user records again. Times are from the command to the first `ping` for a pod with no identity. Each range covers three runs. During each run, user sent `GET /api/user/:id` about every 0.1 seconds for an account with no user record. A 404 is not cached, so each request read Mongo. Every request returned 404, and user did not restart.

- **To open the port, 0.45 to 0.49 seconds:** run `kubectl delete authorizationpolicy/user-mongo peerauthentication/user-mongo`. Mongo keeps its proxy and its localhost address.
- **To go back to stage `proxy`, 4.7 to 5.2 seconds:**
  1. Revert the commit `Allow only user to reach its Mongo, and refuse plaintext`.
  2. Apply `infra/k8s/user-mongo-depl.yaml` and wait for the rollout. If you delete the `Sidecar` first, nothing can reach the old Mongo pod.
  3. Run `kubectl delete sidecar/user-mongo authorizationpolicy/user-mongo peerauthentication/user-mongo`. `kubectl apply` of older manifests does not delete them.

The second rollback replaces the Mongo pod, so it erases every user record.

## Fourth pair: eventlogger to eventlogger-mongo

**Done** with Istio sidecars. The rest of this section is the plan that was followed, then the [results](#results-of-the-fourth-pair).

This is link N5. At the start, it had no credential. Mongoose connects to `mongodb://eventlogger-mongo-srv:27017/eventlogger` with no password and no TLS.

- **It repeats the method of the last two pairs.** Mongo is plain TCP with one caller in the repo and its own port. Only `eventlogger-depl.yaml` names `eventlogger-mongo-srv`. Copy the policies in `infra/k8s/user-mongo-depl.yaml`.
- **A failure reaches no person.** No ingress route and no other service calls eventlogger. Sign-up, sign-in, and the routes of user do not depend on it.
- **It needs two new proxies.** eventlogger has no proxy, so it has no identity yet. Give eventlogger its proxy first, and check that it still reads `system-events` from Kafka.
- **eventlogger exits when Mongo is unreachable at startup** (`eventlogger/src/index.ts`), and Kubernetes restarts it. Expect restarts if a policy refuses the link when the pod starts.

**Decision: accept the loss of the event log.** `eventlogger-mongo-depl.yaml` has no volume, so each rollout that replaces the pod erases the event log. That loss is acceptable on a development cluster, so this pair adds no volume. Add a volume before you apply this pair to a cluster whose event log you need.

### Results of the fourth pair

Measured on a throwaway k3s v1.32.13 cluster with Istio 1.31.5 and `mongo:7.0.50`. Each cell is the answer to `mongosh` with a `ping` and a count of `eventlogger.systemevents`, through the Service and straight to the pod IP. The pod with the identity of user runs as `sa/user`. It shows that a valid identity from another pair gets no access here.

| Caller | Before | Stage `proxy` | Stage `allow only eventlogger` |
|---|---|---|---|
| eventlogger | allowed, plaintext | allowed, mTLS | allowed, mTLS |
| Pod with no identity | ping and read | ping and read | connection reset |
| Pod with another identity | ping and read | ping and read | connection closed through the Service, reset at the pod IP |
| Pod with the identity of user | ping and read | ping and read | connection closed through the Service, reset at the pod IP |

- Before the change, `db.currentOp({$all: true})` showed one client from outside the pod. It had three `nodejs|Mongoose` connections from the IP of the eventlogger pod.
- To see an event reach the event log, sign up and sign in with a new account through the ingress. auth publishes `user_signup` and `user_signin` to `system-events`. Then run `db.systemevents.find({username: '<email>'})` with `mongosh` in the Mongo container. At every stage, both events arrived within 1 second.
- At every stage, sign-up, sign-in, the notifications event, the rules on port 3001, the rules on Redis, and the rules on the Mongo of user worked.
- **eventlogger still reads `system-events` with its proxy.** Its proxy passes the Kafka and Mongo connections in plaintext, because neither destination had a proxy then. eventlogger connected to Mongo and joined `system-events-group` with no restarts.
- **eventlogger connects at startup through the policies.** After a restart at stage `allow only eventlogger`, eventlogger logged `Connected to mongoDB` 17 ms after `Starting up...`, with no restarts. Its Kafka consumer joined the group 27 seconds later.
- **The port fails closed.** With no proxy in the Mongo pod, every caller was refused. A pod with no identity got `ECONNREFUSED`. The other probes and the driver of eventlogger got a closed connection or a reset.
- **An event that arrives while Mongo is unreachable stops eventlogger.** `eventlogger/src/events/consumers/system-event-listener.ts` calls `eventProcessor.processEvent(data)` without `await`. The save failed after the 30-second server selection timeout of the driver. Nothing handled the rejection, so the process exited. `ts-node-dev` kept the container alive, so the pod showed `Running` with no restarts. Port 3000 refused connections, and later events were not stored. The consumer had already committed the offset, so the event that failed was lost. Events published while the process was down were stored after `kubectl rollout restart deploy/eventlogger-depl`. Any Mongo outage longer than the timeout does this, with or without the policies.
- **`db.currentOp` no longer identifies callers.** Mongo sees only its own proxy, at `127.0.0.6` in stage `proxy` and at `127.0.0.1` after the `Sidecar`. Use `istio_tcp_connections_opened_total` from the Mongo proxy. It counted the connections of eventlogger as `spiffe://cluster.local/ns/default/sa/eventlogger` with `mutual_tls`.
- mongod logged that it listens on `127.0.0.1` and on its Unix socket.
- Each rollout that replaced the Mongo pod erased the event log, as expected.
- Each new proxy used about 33 MiB of anonymous memory, and about 50 MiB with the page cache.

### How to roll back the fourth pair

This pair has no credential, so each rollback lets every pod read and change the event log again. Times are from the command to the first `ping` for a pod with no identity. Each range covers three runs. During each run, a client signed in about every 0.5 seconds, so auth published a `user_signin` event each time. Every sign-in returned 200. eventlogger did not restart, and its port 3000 still answered.

- **To open the port, 0.45 to 0.50 seconds:** run `kubectl delete authorizationpolicy/eventlogger-mongo peerauthentication/eventlogger-mongo`. Mongo keeps its proxy and its localhost address.
- **To go back to stage `proxy`, 4.7 to 5.3 seconds:**
  1. Revert the commit `Allow only eventlogger to reach its Mongo, and refuse plaintext`.
  2. Apply `infra/k8s/eventlogger-mongo-depl.yaml` and wait for the rollout. If you delete the `Sidecar` first, nothing can reach the old Mongo pod.
  3. Run `kubectl delete sidecar/eventlogger-mongo authorizationpolicy/eventlogger-mongo peerauthentication/eventlogger-mongo`. `kubectl apply` of older manifests does not delete them.

The second rollback replaces the Mongo pod, so it erases the event log.

## Fifth pair: prometheus to auth

**Done** with Istio sidecars. The rest of this section is the plan that was followed, the change that a prototype forced, then the [results](#results-of-the-fifth-pair).

This is link N2. At the start, it had no credential. Prometheus scraped `auth-srv:3000/metrics` in plaintext every 5 seconds.

- **It has one caller and low impact.** Only `infra/k8s/prometheus-depl.yaml` scrapes `auth-srv:3000`. A failure stops the login metrics, if the rule is correct.
- **It needs two new proxies.** Neither auth nor prometheus had a proxy.
- **Port 3000 must keep accepting plaintext.** ingress-nginx is not in the mesh, and it sends sign-in and sign-up to port 3000. A plaintext caller has no principal, so it cannot match a rule that names one.
- **A mistake in the path rule can block sign-in.** Test encoded and mixed-case variants of `/metrics`, because ingress-nginx sent an encoded traversal to user.
- **auth loses events when Kafka is down at its start.** After auth gets its proxy, check that a sign-up still reaches the event log.

### The planned path rule leaked the metrics

The plan was to allow `/metrics` only from `sa/prometheus`, and every other path from any caller, with `notPaths: ['/metrics']`. A prototype on the test cluster refuted it.

Express matches a route without regard to case, and with an optional trailing slash. It serves the metrics at `/metrics/`, `/Metrics`, `/METRICS`, and `/METRICS/`. The `paths` match of an AuthorizationPolicy is exact and case-sensitive. Those paths matched "every other path", so a pod with no identity got the metrics through the Service and at the pod IP.

The policy in `infra/k8s/auth-depl.yaml` is an allowlist instead:

- `/metrics` is allowed from `cluster.local/ns/default/sa/prometheus`.
- `/api/auth/*` is allowed from any caller. The ingress sends only these paths to auth. Since the [eighth pair](#eighth-pair-the-ingress-links), only the identity of ingress-nginx can reach them.
- Every other path gets `403 RBAC: access denied` from the proxy.

### Results of the fifth pair

Measured on a throwaway k3s v1.32.13 cluster with Istio 1.31.5. `auth-paths.sh` asked each caller for 23 variants of `/metrics`, through `auth-srv` and at the pod IP. It also sent 11 variants through the ingress. A cell says "metrics" when the body held `process_cpu_user_seconds_total`.

| Caller | Before | Stage `proxy` | Stage `allow only prometheus` |
|---|---|---|---|
| prometheus, through `auth-srv` | metrics, plaintext | metrics, mTLS | metrics, mTLS |
| Pod with no identity | metrics | metrics | 403 for every variant |
| Pod with another identity | metrics | metrics | 403 for every variant |
| Pod with the identity of user | metrics | metrics | 403 for every variant |
| ingress-nginx | no variant reached the metrics | no variant reached the metrics | no variant reached the metrics |

- **Before the change, six variants returned the metrics.** They were `/metrics`, `/metrics/`, `/Metrics`, `/METRICS`, `/METRICS/`, and `/metrics?x=1`.
- **The proxy of auth normalizes the path before the policy and Express see it.** It decodes an encoded letter such as `%6d`, and it resolves `.` and `..` segments. With the proxy, `/%6detrics` and `/api/auth/../../metrics` also returned the metrics at stage `proxy`. The proxy keeps the case and the trailing slash. It does not decode `%2f`.
- **Two variants pass the policy and get a 404.** `/api/auth/..%2f..%2fmetrics` and `/api/auth/%2e%2e%2f%2e%2e%2fmetrics` start with `/api/auth/`, so the policy allows them. Express does not decode `%2f`, so no route matches them.
- **Nothing sent through the ingress reached the metrics, at any stage.** ingress-nginx decodes and normalizes the path before it picks a route. Every traversal to `/metrics` went to client, and `..%252f` got a 404 from auth.
- **Prometheus gets the metrics only through `auth-srv`.** At the pod IP, its proxy sends plaintext, and the policy refuses it. The scrape target is `auth-srv:3000`, so the scrape is not affected.
- **A path with other case under `/api/auth/` is refused.** ingress-nginx matches `/api/auth/` without regard to case, and so does Express. `/API/AUTH/currentuser` now gets a 403 through the ingress. The client sends lowercase paths.
- At every stage, sign-up and sign-in through the ingress, the notifications event, the rules on port 3001, and the rules on Redis and on the two Mongo instances worked. Both events of each sign-up reached the event log within 1 second. The Prometheus target stayed `up` with no error, and `login_success_total` grew with each sign-in.
- **The proxy of auth counted the scrapes as `spiffe://cluster.local/ns/default/sa/prometheus` with `mutual_tls`.** It counted the requests from the ingress with `connection_security_policy="none"`.
- **auth connects at startup through the policies.** After a restart at stage `allow only prometheus`, auth logged `Connected to Kafka` 14 ms and `Connected to MongoDB` 36 ms after `Starting up...`, with no restarts. Its proxy passes both connections in plaintext, because neither destination has a proxy. Each restart of auth waited until the Kafka pods were ready with unchanged restart counts for 60 seconds. During the start of the cluster, Kafka restarted twice after its pods looked ready.
- **A new policy does not apply to connections that are already open.** Envoy keeps an open connection on the old filter chain until it drains. A pod with its own proxy held open connections to auth, and it got the metrics for 5 seconds after the policy was applied, at one request per second. A new connection was refused within 1 second. Wait a minute after a change to a policy before you test it.
- **Port 3000 fails open.** With the proxy removed from auth and both policies still in the cluster, every probe got the metrics through the Service and at the pod IP. Express listens on all addresses, and only the proxy checks the caller. Sign-in and the event log kept working. Port 3000 of user is the same. To make the port fail closed, auth would listen on `127.0.0.1`, and a `Sidecar` would send inbound traffic there, as on port 3001 of user. Then a missing proxy would also stop sign-in. This pair does not do that.
- The proxy of auth used 34.9 MiB of anonymous memory, and the proxy of prometheus used 31.7 MiB.

### How to roll back the fifth pair

This pair has no credential, so a rollback lets every pod read the metrics again. Times are from the command to the first `/metrics` with metrics for a pod with no identity, through `auth-srv`. The range covers three runs. During each run, a client signed in through the ingress about every 0.5 seconds. Every sign-in returned 200, auth did not restart, and Prometheus kept scraping.

- **To go back to stage `proxy`, 0.52 to 1.04 seconds:**
  1. Revert the commit `Allow only Prometheus to read the metrics of auth`.
  2. Apply `infra/k8s/auth-depl.yaml`. The Deployment does not change, so no pod restarts.
  3. Run `kubectl delete authorizationpolicy/auth peerauthentication/auth`. `kubectl apply` of older manifests does not delete them.

  The commands took 0.35 to 0.77 seconds of that time.
- **To remove the proxies,** revert the commit `Give auth and prometheus proxies, so that Prometheus scrapes auth over mTLS`, and apply `infra/k8s/auth-depl.yaml` and `infra/k8s/prometheus-depl.yaml`. This restarts auth and prometheus. Restart auth only when Kafka is stable, because auth loses events when Kafka is down at its start. This rollback was not timed.

## Sixth pair: auth to auth-mongo

**Done** with Istio sidecars. The rest of this section is the plan that was followed, then the [results](#results-of-the-sixth-pair).

This is link N3. At the start, it had no credential. Mongoose connected to `mongodb://auth-mongo-srv:27017/auth` with no password and no TLS.

- **It needs one new proxy.** auth has a proxy now.
- **It repeats the method of the Mongo pairs.** Mongo is plain TCP with one caller in the repo and its own port. Only `infra/k8s/auth-depl.yaml` names `auth-mongo-srv`. Copy the policies in `infra/k8s/eventlogger-mongo-depl.yaml`.
- **Add a volume first, in its own commit.** `auth-mongo-depl.yaml` has no volume, so each rollout that replaces the Mongo pod erases every account, and each person must sign up again. The earlier Mongo pairs accepted their data loss. This one should not. Check that an account survives a rollout before you add the proxy.
- **A failure stops sign-in and sign-up.** auth exits when it cannot reach Mongo at startup.

### Results of the sixth pair

Measured on a throwaway k3s v1.32.13 cluster with Istio 1.31.5 and `mongo:7.0.50`. Each cell is the answer to `mongosh` with a `ping` and a count of `auth.users`, through the Service and straight to the pod IP.

| Caller | Before | Stage `volume` | Stage `proxy` | Stage `allow only auth` |
|---|---|---|---|---|
| auth | allowed, plaintext | allowed, plaintext | allowed, mTLS | allowed, mTLS |
| Pod with no identity | ping and read | ping and read | ping and read | connection reset |
| Pod with another identity | ping and read | ping and read | ping and read | connection closed through the Service, reset at the pod IP |
| Pod with the identity of user | ping and read | ping and read | ping and read | connection closed through the Service, reset at the pod IP |

- **Accounts survive a rollout of the Mongo pod.** The volume is the PersistentVolumeClaim `auth-mongo`, 1 GiB, from the default storage class. On k3s, that class is `local-path`. An account made after the move to the volume still signed in after two `kubectl rollout restart deploy/auth-mongo-depl`. Each later rollout of the Mongo pod had an account made just before it, and every account signed in after it. These rollouts were the `proxy` stage, the `allow only auth` stage, the fail-closed test, and the six timed rollbacks.
- **The first rollout onto the volume starts with an empty database.** An account made before it got 400 at sign-in after it.
- **The Deployment uses the `Recreate` strategy.** A rolling update would start a second mongod on the same data directory while the first one holds it.
- **Deleting the claim deletes the accounts.** The reclaim policy of `local-path` is `Delete`. A rollout keeps the claim.
- **auth reconnects to a new Mongo pod without a restart.** auth kept 0 restarts through every rollout of the Mongo pod.
- Before the change, `db.currentOp({$all: true})` showed one client from outside the pod. It had three `nodejs|Mongoose` connections from the IP of the auth pod.
- At every stage, sign-up and sign-in through the ingress, the notifications event, the rules on port 3001, the rules on Redis and on the two other Mongo instances, and the rules on `/metrics` of auth worked. Both events of each sign-up reached the event log within 1 second. The Prometheus target stayed `up` with no error.
- **auth connects at startup through the policies.** After a restart at stage `allow only auth`, auth logged `Connected to Kafka` 53 ms and `Connected to MongoDB` 88 ms after `Starting up...`, with no restarts. The restart waited until the Kafka pods were ready with unchanged restart counts for 60 seconds. A new sign-up reached the event log within 1 second.
- **The port fails closed.** With no proxy in the Mongo pod, every caller was refused. A pod with no identity got `ECONNREFUSED`. The other probes got a closed connection. Every sign-in failed, and auth did not restart. After the proxy came back, every account signed in.
- **auth answers sign-in with 400 while Mongo is unreachable.** Its error handler logged `MongoServerSelectionError` and returned 400, a client error. This pair does not change that.
- **`db.currentOp` no longer identifies callers.** Mongo sees only its own proxy, at `127.0.0.6` in stage `proxy` and at `127.0.0.1` after the `Sidecar`. Use `istio_tcp_connections_opened_total` from the Mongo proxy. It counted the connections of auth as `spiffe://cluster.local/ns/default/sa/auth` with `mutual_tls`.
- mongod logged that it listens on `127.0.0.1` and on its Unix socket.
- The new proxy used 31.0 MiB of anonymous memory and 18.3 MiB of page cache. With the full stack, 465 MB of 7.8 GB stayed available.

### How to roll back the sixth pair

This pair has no credential, so each rollback lets every pod read and change the accounts again. Times are from the command to the first `ping` for a pod with no identity, through `auth-mongo-srv`. Each range covers three runs. During each run, an account made just before the run signed in about every 0.5 seconds. All 10 or 11 sign-ins of each run returned 200, and auth did not restart. After each run, the stage `allow only auth` was applied again, and every account signed in.

- **To open the port, 0.48 to 0.53 seconds:** run `kubectl delete authorizationpolicy/auth-mongo peerauthentication/auth-mongo`. Mongo keeps its proxy and its localhost address. The command took 0.08 to 0.13 seconds of that time.
- **To go back to stage `proxy`, 6.78 to 7.32 seconds:**
  1. Revert the commit `Allow only auth to reach its Mongo, and refuse plaintext`.
  2. Apply `infra/k8s/auth-mongo-depl.yaml` and wait for the rollout. If you delete the `Sidecar` first, nothing can reach the old Mongo pod.
  3. Run `kubectl delete sidecar/auth-mongo authorizationpolicy/auth-mongo peerauthentication/auth-mongo`. `kubectl apply` of older manifests does not delete them.

  The rollout took most of that time. The commands took 6.34 to 7.04 seconds, because `Recreate` stops the old pod before it starts the new one. The accounts stay on the volume.
- **To remove the volume,** revert the commit `Give the Mongo of auth a volume, so that accounts survive a rollout`, and apply `infra/k8s/auth-mongo-depl.yaml`. Mongo starts with an empty database. `kubectl apply` does not delete the claim, so the accounts stay in it until you run `kubectl delete pvc/auth-mongo`. This rollback was not run.

## Seventh pair: the Kafka links

**Done** with Istio sidecars, in three commits. The rest of this section is the plan that was followed, the prototype, then the [results](#results-of-the-kafka-links). The ingress links (N11 and N12) came next, in the [eighth pair](#eighth-pair-the-ingress-links).

### Plan for the Kafka links

**Recommendation: give the brokers a proxy, and keep ZooKeeper out of the mesh.** Convert the five links at once with one policy on port 9092. Prototype A below did this on the test cluster, and every client kept working. Prototype B gives finer control, but Strimzi 0.44.0 drops the settings it needs.

1. **Brokers only.** Add the label `sidecar.istio.io/inject: 'true'` to `spec.kafka.template.pod` and `spec.entityOperator.template.pod`. Do not add it to ZooKeeper.
2. **kafka-ui gets a proxy (N9).** Without one, it is refused once the policy is on.
3. **The policy.** STRICT mTLS on port 9092 only, and an `ALLOW` that lets only auth, user, eventlogger, notifications and kafka-ui reach port 9092. Other ports must stay open, because the cluster operator has no proxy.
4. **Then a Kafka-level check, if it is needed.** Istio decides who may connect, but not who may write which topic. The four allowed services can still write `auth-service.USER_SIGNUP`. Only Kafka ACLs on a SPIFFE principal can stop that (prototype B).

**Order and what a failure stops.** One policy covers all callers, so no caller goes first. The broker roll is the risky step.

- A failure of the consumers (user, eventlogger, notifications) stops only their work. Events wait in Kafka. After a restart, eventlogger saved 15 waiting events.
- A failure of the producer stops sign-up. With ZooKeeper down, sign-up got no answer for 40 seconds. auth loses events when Kafka is down at its start, so restart auth only after `kafka-stable.sh`.
- **A broker roll can stop eventlogger for good.** In two of three rolls, eventlogger's consumer stopped with `KafkaJSNonRetriableError: Replication-factor is invalid`, right after a broker restarted with an empty broker list. The pod stays `Running` and saves nothing until a restart. One roll was without proxies, so a proxy is not the cause. After each broker roll, check eventlogger.
- **The port fails open.** A broker with no proxy accepts plaintext from anyone, even with the policy in place. Kafka binds `0.0.0.0`, and Strimzi does not let you change that.

### Results of the Kafka prototype

Measured on a throwaway k3s v1.32.13 cluster with Istio 1.31.5 and Strimzi 0.44.0. Each probe is a kafkajs 2.2.4 client that lists topics and produces one record. Nothing in the repo changed. Every stage was rolled back.

| Caller to port 9092 | Before | A: proxies on the brokers | A: policy on port 9092 | A: policy, brokers without proxies |
|---|---|---|---|---|
| auth | produce ok | produce ok, mTLS | produce ok | produce ok |
| Pod with the identity `intruder` | produce ok | not probed | `Closed connection` | produce ok |
| Pod with no identity | produce ok | not probed | `ECONNRESET` | produce ok |
| kafka-ui, no proxy | online | online, plaintext | topics request fails with 500 | not probed |

- **ZooKeeper cannot run with a proxy.** ZooKeeper checks the hostname of each quorum peer against its certificate. Behind a proxy, each peer seems to come from `127.0.0.6`, and ZooKeeper logged `Certificate for <127.0.0.6> doesn't match any of the subject alternative names`. All three pods lost the quorum. Strimzi does not allow `ssl.*` options, so you cannot turn the check off. Strimzi's own TLS with client certificates already protects ZooKeeper, and no app reaches it.
- **The brokers and the entity operator run with proxies.** Their roll ended 87 seconds after ZooKeeper recovered. The broker proxies counted mTLS connections from `sa/auth`, `sa/user`, `sa/eventlogger`, `sa/notifications`, the entity operator and the other brokers. Traffic between brokers stayed on Strimzi's TLS inside the mesh.
- **Every check passed with the policy on.** These checks were sign-up, sign-in, the user record, the notifications event, both events in the event log within 1 second, the rules of the earlier pairs, and the sign-in of every remembered account.
- **Memory.** Free memory fell to 233 MB with seven proxies, during the ZooKeeper stage. With four proxies, on the brokers and the entity operator, the lowest was 394 MB. The memory of each proxy was not measured.

**Prototype B: a TLS listener that maps the SVID to a Kafka principal.** An Istio SVID has an empty subject. Its only identity is `URI:spiffe://cluster.local/ns/<ns>/sa/<sa>`, it lasts 24 hours, and it is issued by `O=cluster.local`. The probes got their SVID from the proxy through `OUTPUT_CERTS`.

- **Strimzi 0.44.0 drops the settings.** With `authentication: type: custom`, the operator logged `Configuration option ... is forbidden and will be ignored` for `ssl.client.auth`, `ssl.truststore.type`, `ssl.truststore.location` and `ssl.principal.mapping.rules`. Only `principal.builder.class` got through. Every client was then `ANONYMOUS`.
- **With those lines added by hand, Kafka works as expected.** Reconciliation was paused and the broker ConfigMaps were edited. The stock mapping rule `RULE:^(.*)$/dn=[$1]/` gave every SVID the principal `User:dn=[]`, so mapping rules cannot tell services apart. A 40-line principal builder that reads the URI SAN gave `User:spiffe://cluster.local/ns/default/sa/auth` and `.../sa/intruder`. After an ACL for auth, auth could produce and `intruder` got `Topic authorization failed`. A client with no certificate failed the TLS handshake.
- **B would need more work.** Every client would need TLS code: the three `kafka-wrapper.ts` files, `notifications/src/index.ts`, and kafka-ui. Clients read certificates only at start, so they would have to load new files before the SVID expires after 24 hours. The broker would need a custom class, and Strimzi would need a supported way to set client authentication. One option is `type: tls` with the Istio CA in place of the clients CA. That was not tested.

**How to roll back prototype A.** Remove the template labels and wait for the roll. Then delete the `PeerAuthentication` and the `AuthorizationPolicy`. The roll took about 2 minutes and 20 seconds. **This order is wrong.** When the conversion was rolled back in this order, auth failed to produce for 61 seconds during the roll. Delete the policies first, as in [how to roll back the Kafka links](#how-to-roll-back-the-kafka-links).

### Results of the Kafka links

Measured on a throwaway k3s v1.32.13 cluster with Istio 1.31.5 and Strimzi 0.44.0. Each probe is a kafkajs 2.2.4 client that lists topics and produces one record through `systems-kafka-cluster-kafka-bootstrap:9092`. kafka-ui was asked for its cluster status and topics through its own API.

| Caller to port 9092 | Before | Stage `brokers` | Stage `kafka-ui` | Stage `allow five` |
|---|---|---|---|---|
| auth | produce ok, plaintext | produce ok, mTLS | produce ok, mTLS | produce ok, mTLS |
| Pod with the identity `intruder` | produce ok | produce ok, mTLS | produce ok, mTLS | `Closed connection` |
| Pod with no identity | produce ok | produce ok, plaintext | produce ok, plaintext | `ECONNRESET` |
| kafka-ui | online, plaintext, as `default` | online, plaintext | online, mTLS as `kafka-ui` | online, mTLS, lists the topics |

- **The five services connect with their own identity.** The broker proxies counted `mutual_tls` connections from `sa/auth`, `sa/user`, `sa/eventlogger`, `sa/notifications` and `sa/kafka-ui`.
- **Every check passed at each stage, after one restart of eventlogger.** At stage `brokers`, the roll stopped the consumer of eventlogger, and the event log stayed empty until a restart. The checks were sign-up, sign-in, the user record, the notifications event, both events in the event log within 1 second, the rules of the earlier pairs, the Prometheus target, and the sign-in of every remembered account.
- **Each client connects at startup through the policy.** auth, user, eventlogger, notifications and kafka-ui were restarted at stage `allow five`. Each one connected to Kafka with no restart. notifications joined its consumer group 29 seconds after it started.
- **The operators still work.** The cluster operator, the topic operator and the user operator reach the brokers on port 9091, which is outside the policy. The proxy of the entity operator gives it an identity but no access that it lacked. With the policy on, a reconciliation of the `Kafka` resource finished in 3 seconds with no errors, and the resource stayed `Ready`.
- **kafka-ui needed its own service account.** It ran as `default`, which every pod in the namespace can use, so a policy could not tell it apart. The NodePort 30007 still answers a caller with no identity.
- **Apply the proxies, wait for the roll, then apply the policy.** Clients reach each broker through the headless Service `systems-kafka-cluster-kafka-brokers`. `istioctl proxy-config cluster` shows one `ORIGINAL_DST` cluster for it in each client proxy, with one TLS setting for all brokers. During a roll, some brokers have a proxy and some do not, so some broker gets the wrong TLS setting. A broker with a proxy accepts plaintext only without the policy. Each row below is one roll with auth producing about every 2 seconds:

  | Roll | Policy during the roll | Failed produces | Longest run of failures |
  |---|---|---|---|
  | Add the proxies alone (stage `brokers`) | none | 0 of 80 | none |
  | Add the proxies and the policy in one apply | STRICT | 18 of 94 | 29 seconds |
  | Roll back the proxies, then delete the policies | STRICT | 32 of 73 | 61 seconds |
  | Delete the policies, then roll back the proxies | none | 4 of 91 | 2 seconds, two probes |

  The four failures in the last row were `Replication-factor is invalid` and `No brokers in the broker pool`, the errors of a broker that has just restarted. A cluster at `723e57f` that applies the final `kafka-deployment.yaml` in one step gets the outage of the second row. A new cluster starts its brokers with their proxies, so it should not get one. That was not tested.
- **A broker roll stopped eventlogger at least once in seven.** In the first roll, its consumer stopped with `Replication-factor is invalid` 23 seconds after the apply. After a restart, the waiting events of that sign-up were in the event log. eventlogger was not checked after every roll. In the two rolls with an outage, the consumer crashed with `ECONNRESET`. After the first of those, kafkajs restarted it and it kept saving events. After the second, eventlogger was restarted before it was checked.
- **ZooKeeper has no proxy.** Its three pods kept 0 restarts through every roll.
- **Memory.** Each new proxy used 28.3 to 32.6 MiB of anonymous memory. Before the work, only 116 to 139 MB of 7.8 GB was free with no Kafka proxies, because each broker JVM had grown to 0.5 to 0.65 GB in four hours. Grafana was scaled to 0 during the work. The lowest free memory during a roll was 224 MB. With all five proxies and new broker pods, 327 MB was free. After Grafana came back and the two Kafka probe pods were deleted, 365 MB was free.

### How to roll back the Kafka links

Each rollback lets every pod reach port 9092 again. Delete the policies before you roll back the brokers. In the other order, clients are refused until the last broker loses its proxy. Times run from the first command. Each roll of the brokers can stop eventlogger, so check it after each roll.

- **To open port 9092, 0.9 to 12 seconds:** run `kubectl delete authorizationpolicy/kafka peerauthentication/kafka`. The brokers keep their proxies. In three runs, a pod with no identity produced on its first try, 0.86, 1.05 and 11.93 seconds after the command. That time is mostly the start of the probe through `kubectl exec`. The command took 0.11 to 1.89 seconds.
- **To remove the proxy of kafka-ui, 14.8 seconds in one run.** Open port 9092 first, because kafka-ui without a proxy is refused.
  1. Revert the commit `Give kafka-ui a proxy and its own service account`.
  2. Apply `infra/kafka/kafka-ui.yaml`.
  3. Run `kubectl set serviceaccount deploy/kafka-ui default`. The apply removes `serviceAccountName`, but the API server keeps the old field `serviceAccount` and copies it back. Without this step, kafka-ui keeps running as `kafka-ui`.
  4. Wait for the rollout, then run `kubectl delete serviceaccount kafka-ui`. If you delete it before step 3, no new kafka-ui pod can start. The test cluster logged `serviceaccount "kafka-ui" not found`.

  kafka-ui has no readiness probe, so `kubectl rollout status` returns before kafka-ui answers. The time is to the first `online` answer from its API.
- **To remove the proxies of the brokers, 126 seconds:** revert the commit `Give the Kafka brokers and the entity operator a proxy`, apply `infra/kafka/kafka-deployment.yaml`, and wait until the three brokers and the entity operator are ready without `istio-proxy`. Alone, this took 125.8 seconds. The full rollback in the order above took 126.9 seconds, because the roll takes almost all of the time.

## Eighth pair: the ingress links

**Done** with Istio sidecars, in three commits. This is links N11 and N12. The rest of this section is the plan that was followed, the prototype, then the [results](#results-of-the-ingress-links). The prototype changed nothing in the repo, and every stage of it was rolled back on the test cluster.

### Plan for the ingress links

**Recommendation: give ingress-nginx and client proxies, make nginx dial the Service, and then require the identity of ingress-nginx on port 3000.** The prototype did this, and every browser path kept working.

1. **A proxy in ingress-nginx.** Add the pod label `sidecar.istio.io/inject: 'true'` through the Helm value `controller.podLabels`. ingress-nginx is installed from the quick start, so this is not a manifest in the repo. Document the value in the README.
2. **The annotation `nginx.ingress.kubernetes.io/service-upstream: 'true'` on `infra/k8s/ingress-srv.yaml`.** Without it, the proxy changes nothing (see the results). `upstream-vhost` is not needed, and the Ingress does not need to be split.
3. **A proxy in client**, with the pod label in `infra/k8s/client-depl.yaml`.
4. **A VirtualService for the host `example-app.com`** that routes to `ingress-nginx-controller.ingress-nginx.svc.cluster.local` port 80. Without it, N12 stays plaintext.
5. **The policies.** STRICT on all of auth, user and client. On port 3000, allow only `cluster.local/ns/ingress-nginx/sa/ingress-nginx`, and keep the rules for `/metrics` (prometheus) and port 3001 (notifications).

Steps 1 to 4 change no answer for any caller. Step 5 depends on steps 1 and 2. **Roll back the policies first**, as with Kafka.

**N12 can be encrypted and attributed, but not refused.** Port 80 of ingress-nginx serves browsers, which have no identity. The proxy of ingress-nginx counts the calls of client as `sa/client`, but nginx forwards them to auth with its own identity. The session cookie stays the only proof of the user. To refuse other callers on N12, client would have to call auth and user directly during server rendering. That is a change to `client/api/build-client.js`, and it was not tested.

### Results of the ingress prototype

Measured on a throwaway k3s v1.32.13 cluster with Istio 1.31.5 and ingress-nginx 1.15.1 from Helm, with `hostPort` 80 and 443 and the `Recreate` strategy. A lab-only Service with NodePorts 30080 and 30443 stood in for the NodePorts of the quick start. `ig-probe.sh` sent each request through each browser path. A loop on the Mac sent `GET /` with a session cookie and `GET /api/user/:id` every 0.5 to 1 second through hostPort 80, for the whole session.

| Caller to port 3000 | Before | Stage `proxy` | Stage `upstream` | Stage `client proxy` and VirtualService | Stage `strict` |
|---|---|---|---|---|---|
| ingress-nginx to auth and user | plaintext | plaintext | mTLS as `sa/ingress-nginx` | mTLS as `sa/ingress-nginx` | mTLS, allowed |
| ingress-nginx to client | plaintext | plaintext | plaintext | mTLS as `sa/ingress-nginx` | mTLS, allowed |
| client to ingress-nginx (N12) | plaintext | plaintext | plaintext | mTLS as `sa/client` | mTLS as `sa/client` |
| Pod with no identity | 200, 401, 500 | same | same | same | connection reset |
| Pod with another identity, or the identity of user | 200, 401, 500 | same | same | same | 403 |
| NodePort 31515 of auth (`infra/dev/auth-dev-srv.yaml`) | 200 | not probed | not probed | not probed | connection reset |

The three codes are auth, user and client. client answers a direct call with 500 at every stage, because server rendering then sends `Host: client-srv:3000`, which no ingress rule matches.

- **Every browser path worked at every stage.** These were hostPort 80 from the Mac, hostPort 443, NodePorts 30080 and 30443, `kubectl port-forward` to 443, and the Service on port 80. Each one served the page, `/api/auth/currentuser`, and a page rendered as signed in. Port 443 kept the certificate of nginx and h2. The websocket of `/_next/webpack-hmr` got 101. The admission webhook of ingress-nginx still validated the Ingress.
- **A proxy in ingress-nginx alone changes nothing on N11.** nginx dials the pod IPs. The proxy has a listener for each Service IP on port 3000, but none for pod IPs, so the traffic leaves through `PassthroughCluster` in plaintext. With `service-upstream`, nginx dials the Service IP, and the listener for that IP routes any Host header (its domain is `*`). The annotation took effect with no failed request in 51.
- **N12 needs the VirtualService.** The Service of ingress-nginx names its port `http`, so the proxy of client routes port 80 by the Host header. Server rendering sends `Host: example-app.com`, which matched no Service, so it left in plaintext. After the VirtualService, 106 calls in 60 seconds arrived as `sa/client` with `mutual_tls`, and none in plaintext.
- **nginx no longer sees the address of the browser.** With the proxy, it logged `127.0.0.6` for every browser request. The apps do not use the address. Excluding ports 80 and 443 from capture would keep it, but then a client with a proxy sends mTLS to a port that nginx reads as plaintext. That variant was not run.
- **The `/metrics` rule of N2 holds.** At stage `strict`, the 23 variants of `/metrics` got a reset for the pod with no identity, through `auth-srv` and at the pod IP. The other two probes got 403 through `auth-srv` and a reset at the pod IP. A call from a pod with a proxy to a pod IP leaves in plaintext, so STRICT resets it. Prometheus still got the metrics through `auth-srv`. The 11 variants through the ingress gave the same answers as before.
- **The port 3001 rule of N13 holds.** notifications got 200. The pod with no identity got a reset, and the pod with another identity got 403.
- **Every earlier check passed at stage `strict`.** These were sign-up, sign-in, the user record, the notifications event, both events in the event log within 1 second, the Prometheus target, and the sign-in of the nine remembered accounts.
- **Without `service-upstream`, stage `strict` stops the site.** With the annotation removed, every browser request got 502 within 1.6 seconds. With it back, the site answered within 1 second.
- **The fields that `source_workload` shows can be forged.** `build-client.js` copies every header of the browser into its call to the ingress, including the `x-envoy-peer-metadata` headers that a proxy adds. The proxy of ingress-nginx then credited plaintext calls to `probe-other` and `ingress-nginx-controller`. Only `source_principal` comes from mTLS.
- **Each rollout of ingress-nginx stops the site, with or without a proxy.** With one replica, `Recreate` and hostPort, the old pod stops before the new one starts. With a proxy, Envoy keeps the port open and answers 503 while nginx is down, where it would otherwise be refused. One run each:

  | Rollout | Rollout time | Failed requests | Longest run of failures |
  |---|---|---|---|
  | Add the proxy | 45.7 s | 47 of 96 | 24.7 s |
  | Restart, with the proxy, at stage `strict` | 48.0 s | 68 of 106 | 40.7 s |
  | Restart, with the proxy, at stage `strict` | 86.7 s | 78 of 156 | 41.7 s |
  | Remove the proxy | 34.1 s | 36 of 103 | 23.6 s |
  | Restart, no proxy (control) | 44.7 s | 64 of 114 | 37.1 s |

  The second restart took longer because the old pod got SIGTERM 31.7 seconds after the command. During each rollout, server rendering also failed while the new pod was not ready, because the Service has no endpoint then, while hostPort already reaches the pod.
- **A rollout of client lost one request.** Adding its proxy took 6.0 seconds, and removing it took 2.6 seconds. Each lost one server rendering to a 3-second timeout. A restart without a proxy lost four. Next.js in dev mode compiles the page on the first request.
- **Memory.** The proxy of ingress-nginx used 32.3 MiB of anonymous memory, and the proxy of client used 37.6 MiB. Free memory fell to 40 MB after the ingress proxy started, so kafka-ui and Grafana were scaled to 0 during the work and restored after it.

### Results of the ingress links

Measured on the throwaway cluster of the prototype: k3s v1.32.13, Istio 1.31.5, and ingress-nginx 1.15.1 from Helm chart 4.15.1, with `hostPort` 80 and 443 and the `Recreate` strategy. The lab-only Service was not there this time, so NodePorts 30080 and 30443 were not probed. A loop on the Mac sent `GET /` with a session cookie and `GET /api/user/:id` about every 0.5 seconds through hostPort 80, for the whole session. `ig-probe.sh` checked each browser path: hostPort 80 from the Mac, hostPort 443 and 80 from a pod, the Service on port 80, and `kubectl port-forward` to 443. Each number is from one run.

Each stage is one commit, applied in this order:

1. `Give ingress-nginx a proxy and make it dial the Services`. The README command was run as written, then `infra/k8s/ingress-srv.yaml` was applied.
2. `Give client a proxy and route example-app.com to ingress-nginx in the mesh`.
3. `Require the identity of ingress-nginx on port 3000 of auth, user and client`.

| Hop | Before | Commit 1 | Commit 2 | Commit 3 |
|---|---|---|---|---|
| ingress-nginx to auth and user | plaintext | mTLS as `sa/ingress-nginx` | mTLS as `sa/ingress-nginx` | mTLS, allowed |
| ingress-nginx to client | plaintext | plaintext | mTLS as `sa/ingress-nginx` | mTLS, allowed |
| client to ingress-nginx (N12) | plaintext | plaintext | mTLS as `sa/client` | mTLS as `sa/client` |

- **ingress-nginx reaches auth, user and client with its own identity.** After commit 1, the proxies of auth and user counted the requests of ingress-nginx as `sa/ingress-nginx` with `mutual_tls`. client had no proxy until commit 2, so that hop stayed plaintext. After commit 2, the proxy of client counted them the same way.
- **N12 crosses over mTLS.** During the probes of commit 2, the proxy of ingress-nginx counted 150 calls from `sa/client` with `mutual_tls`. Only calls with `Host: example-app.com` take the VirtualService. During a direct call to client, server rendering sends `Host: client-srv:3000`. That call leaves in plaintext and gets 404 from nginx, so client answers 500, as in the [prototype](#results-of-the-ingress-prototype).
- **Every browser path kept working.** Each one served the page, `/api/auth/currentuser`, and a page rendered as signed in. Port 443 kept the certificate of nginx and h2. The websocket of `/_next/webpack-hmr` got 101. The admission webhook of ingress-nginx validated the Ingress in a server-side dry run. nginx logged `127.0.0.6` for every browser request, as in the prototype.
- **The README command stopped the site for 40.2 seconds.** The newest chart was 4.15.1, the installed version, so only the label changed. On a cluster with an older chart, the command would also upgrade ingress-nginx, because it names no `--version`. The rollout took 66 seconds. The browser loop lost 63 of 157 requests, 53 to a timeout or a refused connection and 10 to 503. The longest run of failures ran from 21.9 to 62.7 seconds after the command. In the prototype, the longest run in a rollout of ingress-nginx was 23.6 to 41.7 seconds.
- **`service-upstream` took effect with no failed request in 40.**
- **Adding the proxy of client lost one request.** The apply and the rollout of client took 7 seconds. One of 113 requests failed, a server rendering that hit the 3-second timeout, as in the prototype.
- **Commit 3 lost no browser request.** None of 121 failed, through the apply and a wait of 65 seconds after it.
- **Port 3000 refuses direct calls from other pods.** A pod with no identity got a connection reset from auth, user and client, with curl exit code 56. Pods with the identity `intruder` or the identity of user got 403. A call from the pod of ingress-nginx got 200 from auth, 401 from user because it sent no cookie, and 500 from client because of the Host header.
- **On auth, ingress-nginx can reach only `/api/auth/*`, and not all of port 3000.** Step 5 of the plan says port 3000. The commit keeps the path rule that the prototype tested, so `/metrics` stays closed to ingress-nginx too. user and client allow ingress-nginx on all of port 3000. user no longer needs `portLevelMtls`, because both of its ports are STRICT.
- **The `/metrics` rule of N2 holds.** For the 23 variants of `/metrics`, a pod with no identity got a reset through `auth-srv` and at the pod IP. Pods with the identity `intruder` or the identity of user got 403 through `auth-srv` and a reset at the pod IP. Prometheus got the metrics through `auth-srv`. The 11 variants through the ingress gave the same answers as before: 404 from client, except one 308 and one 404 from nginx.
- **The port 3001 rule of N13 holds.** notifications got 200. A pod with no identity got a reset, and a pod with another identity got 403.
- **Every earlier check passed after commit 3.** These were sign-up, sign-in, the user record, the notifications event, both events in the event log within 1 second, the Prometheus target, and the sign-in of the nine remembered accounts. On port 9092, auth produced, the pod with the identity `intruder` got `Closed connection`, and a pod with no identity got `ECONNRESET`. kafka-ui showed the cluster online with 3 brokers.
- **Memory.** Grafana and kafka-ui were scaled to 0 during the work. Free memory was 323 to 484 MB during the three stages. The prototype measured the two new proxies at 32.3 MiB for ingress-nginx and 37.6 MiB for client.
- **The final check ran out of memory.** Grafana, kafka-ui and two Kafka probe pods came back for it, and free memory fell to 52 MB. At 22:27:34 UTC, the node ran out of memory, and the kernel killed the JVM of the broker `systems-kafka-cluster-kafka-2`. The node was `NotReady` for a short time, and the broker `systems-kafka-cluster-kafka-1` and the Strimzi operator restarted. The browser loop failed for 71.4 seconds, first with timeouts and then with 503 `no healthy upstream` from client. After Kafka was stable for 120 seconds, the full check passed again, and none of 335 browser requests failed. During that check, the kernel killed ZooKeeper in `systems-kafka-cluster-zookeeper-0` once, for the same reason. Afterwards, 404 MB was free. The node has 7.8 GB. The full stack with these proxies needs more.

### How to roll back the ingress links

Roll back the policies first, as with Kafka. In the prototype, removing `service-upstream` while the policies were on made every browser request fail with 502. The first rollback below was run once on the committed files, with the browser loop running. The others were not run again. Their numbers come from the [prototype](#results-of-the-ingress-prototype), where each one was run once with the browser loop running.

- **To open port 3000, 3.5 seconds in one run:**
  1. Revert the commit `Require the identity of ingress-nginx on port 3000 of auth, user and client`.
  2. Apply `infra/k8s`. The Deployments do not change, so no pod restarts.
  3. Run `kubectl delete authorizationpolicy/client peerauthentication/client`. `kubectl apply` of older manifests does not delete them.

  The time runs from the apply to the first 200 for a pod with no identity. The apply took 3.3 seconds, mostly a lab script that waited on rollouts, and the delete took 0.2 seconds. None of 13 browser requests failed. In the prototype, which applied only the policies, three runs took 0.58 to 1.46 seconds. After the run, commit 3 was applied again, and none of 112 browser requests failed.
- **To remove the VirtualService and the proxy of client:**
  1. Run `kubectl delete virtualservice/example-app`. N12 goes back to plaintext.
  2. Revert the commit `Give client a proxy and route example-app.com to ingress-nginx in the mesh`.
  3. Apply `infra/k8s/client-depl.yaml` and wait for the rollout.

  The revert removes the VirtualService from `infra/k8s/ingress-srv.yaml`, but `kubectl apply` does not delete it from the cluster, so step 1 is needed. In the prototype, deleting the VirtualService lost no browser request. Removing the proxy of client took 2.6 seconds, and one server rendering timed out.
- **To remove `service-upstream`,** open port 3000 first. Then remove the annotation `nginx.ingress.kubernetes.io/service-upstream` from `infra/k8s/ingress-srv.yaml`, and apply the file. The commit `Give ingress-nginx a proxy and make it dial the Services` added it, together with the README step. nginx dials the pod IPs again, so N11 goes back to plaintext. In the prototype, no browser request failed.
- **To remove the proxy of ingress-nginx,** drop the Helm value `controller.podLabels.sidecar\.istio\.io/inject` and upgrade the release. If you installed ingress-nginx from the YAML manifest, remove the label from the pod template instead. In the prototype, the label was removed with `kubectl patch`, and the rollout took 34.1 seconds. The site failed from 7.2 to 33.0 seconds after the command, as in any rollout of ingress-nginx. The Helm form was not tested.

### Why the other links come later

| Pair | Why it is not next |
|---|---|
| auth and user | They have no direct link. Each would convert its own link to Kafka. |
| auth, user, eventlogger, or notifications to Kafka (N6 to N8, N14) | **Done.** See [the results](#results-of-the-kafka-links). The original reason follows. This is the most valuable target, because a forged event creates users. It is also the hardest. Five workloads share port 9092. Kafka's default principal comes from the certificate subject, and a SPIFFE ID is in the URI SAN. With Istio ambient mode, the NetworkPolicy that Strimzi generates may block port 15008. |
| ingress-nginx to auth, user, and client (N11) | **Done.** See [the results](#results-of-the-ingress-links). The original reason follows. While ingress-nginx is outside the mesh, port 3000 of auth and user must accept plaintext, and it fails open without the proxy. A proxy in ingress-nginx would change the path of all browser traffic. |

### Decision: Istio with sidecars

The issuer is Istio 1.31.5 in sidecar mode. Only pods with the label `sidecar.istio.io/inject: 'true'` get a proxy and an SVID, so a workload joins the mesh only when its manifest asks. ZooKeeper stays out. ingress-nginx has no manifest in the repo, so it gets the label through a Helm value, with the command in the README.

- **Sidecar and not ambient.** The stage `both` needs the app to know the identity of the caller. A sidecar passes it in the `x-forwarded-client-cert` header. In ambient mode, the app sees it only with an extra waypoint proxy.
- **Istio and not SPIRE.** With SPIRE alone, user and notifications would load and rotate certificates in code. Redis can match a certificate to a user only by its common name, and a SPIFFE ID is in the URI SAN.
- **Versions.** Istio 1.31 needs Kubernetes 1.32 or later. Istio 1.32 needs 1.33, where Strimzi 0.44.0 needs a [workaround](https://github.com/strimzi/strimzi-kafka-operator/issues/11386).

`infra/istio/` is not part of this. It holds a gateway, a virtual service, and an exported Istio 1.23.0 injector template, and no documented command applies them.

## Map from check output to rows

`--check` reads this block. It fails when a reference has no entry, or when an entry matches no reference.

```check-map
S6  README.md:19,46
F3  auth/README.md:28
S1  auth/README.md:40,45
F8  auth/README.md:41
S1  auth/src/index.ts:10-11
F8  auth/src/index.ts:14-15
F2  auth/src/models/user.ts:8,23,32
F8  auth/src/routes/__test__/current-user.test.ts:34
F3  auth/src/routes/__test__/session-lifetime.test.ts:5
F3  auth/src/routes/__test__/signin.test.ts:17,25,37,47,55
F3  auth/src/routes/__test__/signout.test.ts:9
F3  auth/src/routes/__test__/signup.test.ts:17,27,35,45,55,65
F2  auth/src/services/password.ts:7,14
S1  auth/src/services/session-token.ts:11
S7  auth/src/test/setup.ts:42
F8  auth/src/test/setup.ts:43
F3  auth/src/test/setup.ts:73
F8  common/src/middlewares/current-user.ts:36
F8  common/test/current-user.test.js:20
F1  infra/istio/injector-configmap.yaml:434,436,439,443,446,450,462,519,536,539,541,552,554,556,557,558,726,728,731,735,738,746,787,799,802,804,807,808,809,1065,1068,1072,1075,1083,1116,1120,1158,1170,1173,1175,1184,1185,1186,1418,1419,1425,1454,1461,1462,1463,1742,1744,1747,1751,1754,1762,1797,1806,1807,1808,1872,1934
S1  infra/k8s/auth-depl.yaml:27,29,31
F8  infra/k8s/auth-depl.yaml:32,36
S6  infra/k8s/grafana-depl.yaml:44,46-47,49,51-52
F8  infra/k8s/user-depl.yaml:27,31
U2  infra/kong_gateway(NOT_WORKING)/kong_hybrid-notworking/README.md:17
U1  infra/kong_gateway(NOT_WORKING)/kong_hybrid-notworking/README.md:20-21
U1  infra/kong_gateway(NOT_WORKING)/kong_hybrid-notworking/values-cp.yaml:10,17-18
U3  infra/kong_gateway(NOT_WORKING)/kong_hybrid-notworking/values-cp.yaml:24-25,69
U4  infra/kong_gateway(NOT_WORKING)/kong_hybrid-notworking/values-cp.yaml:30
U2  infra/kong_gateway(NOT_WORKING)/kong_hybrid-notworking/values-cp.yaml:35
U1  infra/kong_gateway(NOT_WORKING)/kong_hybrid-notworking/values-dp.yaml:10,23-25
U2  infra/kong_gateway(NOT_WORKING)/kong_hybrid-notworking/values-dp.yaml:30
U6  infra/traefik_NOTWORKING/NOT_WORKING/00-role.yaml:11
F4  infra/traefik_NOTWORKING/NOT_WORKING/default-values.yaml:89,438,848,930,938,951,958
F5  infra/traefik_NOTWORKING/traefik-resources.yaml:96,129
F6  user/README.md:35,37
F8  user/src/index.ts:10-11
F8  user/src/test/setup.ts:39
```

### False positives

| ID | What matched | Why it is not an inventory item |
|---|---|---|
| F1 | Istio injector template | Istio's own identity mounts, projected tokens, and optional pull secrets. The template defines no application secret. |
| F2 | `password` in auth models and `password.ts` | Types and parameters for a person's password. The stored value is a salted scrypt hash. |
| F3 | `password` in auth tests and the `curl` example | Sample sign-up data. Tests use an in-memory Mongo. |
| F4 | Traefik chart defaults | Empty or commented-out fields from the vendor's `values.yaml` |
| F5 | Traefik ServiceAccount token mount | A short-lived token that Kubernetes creates for the pod |
| F6 | `DOCKER_USERNAME` | An account name in a `docker build` example, not a credential |
| F7 | `secret/my-kafka-user-secret created` | **Fixed.** The line is deleted from the README. It was sample terminal output, and S2 covered the Secret. |
| F8 | `JWT_PUBLIC_KEY` | The public half of S1. It verifies tokens and cannot sign them, so it is in a ConfigMap. |

The issue's `rg` command finds three lines that the script does not list: `values-cp.yaml:29`, `default-values.yaml:950`, and `default-values.yaml:957`. All three are comments above lines that U4 and F4 cover.
