# Blog posts

I will be writing blog posts about the things I learned while creating this project. I will be posting them on my [blog](https://www.travisallister.com/blog). Here are the blog posts that I have written so far and the ones that I am planning on writing. The repo is used to demonstrate the concepts that I write about in my blog posts to show how they can be implemented in a real-world application.

- [Scalable Microservices Made Easy: A NodeJS Template with Kafka, Kubernetes, and Redis](https://www.travisallister.com/post/scalable-microservices-made-easy-a-nodejs-template-with-kafka-kubernetes-and-redis)
- [Using Skaffold for local development](https://www.travisallister.com/post/using-skaffold-for-development-in-kubernetes)
- [Integrating Kafka into Your Kubernetes Microservice Application](https://www.travisallister.com/post/integrating-kafka-into-your-kubernetes-microservice-application)
- [Creating custom prometheus metrics in your nodejs application](https://www.travisallister.com/post/unlocking-the-power-of-prometheus-implementing-custom-metrics-in-your-node-js-application-with-kube) 
- [Intergrading Prometheus and Grafana into your Kubernetes Microservice Application]() Implemented just need to write the blog post

# microservice-examples (Work in progress)

I am planning on creating a nodejs project that will be a good starting point for creating a microservice application. This will be a good Template for creating a microservice application.

## Dev endpoints

- [Kafka UI](http://localhost:30007/) This endpoint is only available after you install the Kafka cluster (step 3). The deployment is in the kafka-ui.yaml file.
- [Prometheus](http://localhost:30090/graph) This endpoint is only available when you run start the deployment `skaffold dev`. The deployment is in the `prometheus-depl.yaml` file.
- [Grafana](http://localhost:30008/) This endpoint is only available when you run start the deployment `skaffold dev`. The deployment is in the `grafana-depl.yaml` file. Sign in at `http://localhost:30008/3000/login` with the login from `grafana-admin-secret`.

# Currently working on

- Seems like this microservice template is near completion. I will be adding more feature as things arise. I would like to add an API gateway, and a service discovery tool.
- I will add Grafana and Prometheus for monitoring and visualization before I consider this project complete.

Now I will be looking into implementing some of the system designs that [bytebyteGo](https://bytebytego.com/courses/system-design-interview/scale-from-zero-to-millions-of-users) has on their website. I will put these into a seperate repository, also I will ommit the reasoing behind the system design as it is already explained on their website. I highly recommend checking out their website if you are interested in system design and improving your system design skills. I am not affiliated with bytebyteGo in any way. They have a great platform for learning system design.

# Microservice Architecture Diagram

![](screenshots/microservice_diagram.png)

# Pre-requisites

- Docker
- Kubernetes (comes with Docker Desktop)
- Skaffold (`brew install skaffold`)
  - Skaffold is a tool that facilitates continuous development for Kubernetes applications. You can iterate on your application source code locally then deploy to local or remote Kubernetes clusters.
- helm (`brew install helm`)
- ingress-nginx [Install instructions](https://kubernetes.github.io/ingress-nginx/deploy/#quick-start)

# How to run locally

1. Clone the repository
   - Create secrets for the service:
     - Create the key pair for the session tokens with the commands in [auth/README.md](auth/README.md#create-the-keys-for-the-session-tokens). auth and user do not start without it.
     - `kubectl create secret generic grafana-admin-secret --from-literal=admin-user=admin --from-literal=admin-password='<choose-a-password>'`
     - Replace `<choose-a-password>` with your own value. Grafana does not start without this secret.
   - Install the kafka operator
     - `helm repo add strimzi https://strimzi.io/charts/`
     - `helm install my-kafka-operator strimzi/strimzi-kafka-operator --version 0.44.0`
     - Keep this version. Strimzi 0.45.0 removed Kafka 3.7.0, and 0.46.0 removed ZooKeeper. The manifests in `infra/kafka` use both.
   - Install Istio
     - `helm repo add istio https://blob.istio.io/istio-release/charts`
     - `helm install istio-base istio/base --version 1.31.5 -n istio-system --create-namespace`
     - `helm install istiod istio/istiod --version 1.31.5 -n istio-system --set resources.requests.memory=256Mi --set env.ENABLE_NATIVE_SIDECARS=true --wait`
     - Istio 1.31 needs Kubernetes 1.32 to 1.37. On 1.33 or later, Strimzi 0.44.0 does not start until you run `kubectl set env deployment/strimzi-cluster-operator STRIMZI_KUBERNETES_VERSION="major=1,minor=33"` with your minor version ([Strimzi issue 11386](https://github.com/strimzi/strimzi-kafka-operator/issues/11386)).
     - The first `--set` lowers the memory request from 2 GB, so that istiod fits on a laptop. The second starts the proxy before the app container.
     - Only pods with the label `sidecar.istio.io/inject: 'true'` get a proxy and an identity.
   - Give ingress-nginx a proxy, after Istio is installed
     - `helm upgrade ingress-nginx ingress-nginx --repo https://kubernetes.github.io/ingress-nginx -n ingress-nginx --reuse-values --set-string 'controller.podLabels.sidecar\.istio\.io/inject=true'`
     - If you installed ingress-nginx from the YAML manifest, add the same label to the pod template of the Deployment `ingress-nginx-controller`.
     - The site is down for up to a minute while the controller restarts.
     - On a cluster that already runs the app, run this before you apply `infra/k8s`. The policies there accept browser traffic only from the proxy of ingress-nginx, so without it every request fails.
2. Edit hosts file to add the domain name
   - `sudo nano /etc/hosts`
   - Add the following line: `127.0.0.1 example-app.com`
3. Run the commands: (I seperated kafka from the skaffold file because it was causing issues with the skaffold file, I will fix this later)

- Install the Kafka cluster in this order. The policy refuses any broker or client that has no proxy yet.
  1. `kubectl apply -f infra/kafka/kafka-deployment.yaml -f infra/kafka/kafka-ui.yaml`
  2. Wait until the three brokers and the entity operator show `2/2` in `kubectl get pods`.
  3. `kubectl apply -f infra/kafka/kafka-policy.yaml`
  4. If step 1 restarted brokers that were already running, run `kubectl rollout restart deploy/eventlogger-depl`. A broker restart can stop the consumer of eventlogger while its pod still shows `Running`.
- Start develop environment: `skaffold dev` from the root directory

4. Ensure your browser does NOT have the dns cached version of `example-app.com` by restarting the browser or clearing the cache or open in incognito mode ;)
5. Visit `http://example-app.com/` in your browser you should see the UI for the application.

## Troubleshooting

### Make sure strimzi operator is running before running the kafka deployment

```
k get pods
NAME                                       READY   STATUS    RESTARTS      AGE
strimzi-cluster-operator-97fd6b494-76kxf   1/1     Running   6 (20m ago)   2d

# Run the kafka deployment
k apply -f infra/kafka/kafka-deployment.yaml
kafka.kafka.strimzi.io/systems-kafka-cluster created
configmap/kafka-metrics created
```

### Now you should see the kafka pods running

Here is an example of the pods running it takes about 2-3 minutes for the pods to get into the running and stable state.

```
k get pods
NAME                                                     READY   STATUS    RESTARTS      AGE
strimzi-cluster-operator-97fd6b494-76kxf                 1/1     Running   6 (23m ago)   2d
systems-kafka-cluster-entity-operator-7b65f6979b-lqrmm   2/2     Running   0             31s
systems-kafka-cluster-kafka-0                            2/2     Running   2 (65s ago)   72s
systems-kafka-cluster-kafka-1                            2/2     Running   2 (65s ago)   72s
systems-kafka-cluster-kafka-2                            2/2     Running   2 (65s ago)   72s
systems-kafka-cluster-zookeeper-0                        1/1     Running   0             2m9s
systems-kafka-cluster-zookeeper-1                        1/1     Running   0             2m9s
systems-kafka-cluster-zookeeper-2                        1/1     Running   0             2m9s
```

### Now you can run the skaffold dev command

I ommited the output because it is quite long but you should see the services starting up and connecting to kafka and mongoDB

```
skaffold dev
[...]
Watching for changes...
[user]
[user] > user@1.0.0 start
[auth]
[user] > ts-node-dev --poll src/index.ts
[auth] > auth@1.0.0 start
[auth] > ts-node-dev --poll src/index.ts
[auth]
[user]
[auth] [INFO] 11:32:59 ts-node-dev ver. 2.0.0 (using ts-node ver. 10.9.2, typescript ver. 5.5.3)
[user] [INFO] 11:32:59 ts-node-dev ver. 2.0.0 (using ts-node ver. 10.9.2, typescript ver. 5.5.3)
[user] Starting up...
[user] (node:25) [DEP0040] DeprecationWarning: The `punycode` module is deprecated. Please use a userland alternative instead.
[user] (Use `node --trace-deprecation ...` to show where the warning was created)
[user] Connected to mongoDB
[user] listening on port 3000 user service is running...
[auth] Starting up...
[auth] (node:24) [DEP0040] DeprecationWarning: The `punycode` module is deprecated. Please use a userland alternative instead.
[auth] (Use `node --trace-deprecation ...` to show where the warning was created)
[auth] Connected to Kafka
[auth] {"level":"WARN","timestamp":"2024-07-16T11:33:02.278Z","logger":"kafkajs","message":"KafkaJS v2.0.0 switched default partitioner. To retain the same partitioning behavior as in previous versions, create the producer with the option \"createPartitioner: Partitioners.LegacyPartitioner\". See the migration guide at https://kafka.js.org/docs/migration-guide-v2.0.0#producer-new-default-partitioner for details. Silence this warning by setting the environment variable \"KAFKAJS_NO_PARTITIONER_WARNING=1\""}
[auth] Connecting to Kafka producer...
[auth] Connected to Kafka producer
[auth] Consumer found
[auth] Producer found
[auth] {"level":"INFO","timestamp":"2024-07-16T11:33:02.298Z","logger":"kafkajs","message":"[Consumer] Starting","groupId":"system-events-group"}
[auth] {"level":"INFO","timestamp":"2024-07-16T11:33:05.436Z","logger":"kafkajs","message":"[ConsumerGroup] Consumer has joined the group","groupId":"system-events-group","memberId":"auth-a6809e31-339e-49f0-9b08-bd6190ce2414","leaderId":"auth-a6809e31-339e-49f0-9b08-bd6190ce2414","isLeader":true,"memberAssignment":{"system-events":[0]},"groupProtocol":"RoundRobinAssigner","duration":3137}
[auth] Kafka consumer connected
[auth] Connected to MongoDB
[auth] Listening on port 3000
```

# Run tests

- Each service has its own tests that can be run by running `npm run test` in the service directory

# System Design

- I want both async and sync communication between services
  - I want to use a message broker for async communication (Kafka, RabbitMQ, etc.) <-- Kafka
  - I want to use REST for sync communication
- I want to use a database for storing data (Postgres, mongoDB)
- I want to use a caching layer (Redis)
- I want to use a service discovery tool (Consul, etcd) <-- Maybe not needed
- I will use Ingress Controller for routing traffic to services
- Testing will be done using Jest
- I will use Docker for containerization
- I will use Kubernetes for orchestration

## This is later down the road

- I will use Prometheus for monitoring
- I will use Grafana for visualization

# A lot of the stuff learned from this project will be from the following sources:

One course that I learned a lot from is stephen grider's microservices course on udemy. I will be using a lot of the concepts learned from that course in this project. I highly recommend anyone starting with microservices to take this course. I am not affiliated with Stephen Grider in any way. I just think he is a great teacher and this course is worth mentioning. [Stephen Grider's Microservices course](https://www.udemy.com/course/microservices-with-node-js-and-react/).
