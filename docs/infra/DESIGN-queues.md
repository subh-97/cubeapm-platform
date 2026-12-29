# Infrastructure: RabbitMQ, Amazon MQ, Amazon MSK and Queues

A short addition to `DESIGN-kafka-nginx.md`: these pages are its Kafka pages (sections 2 to 4) over other systems, and only what is new is written here. The choices and what each cost are in `docs/decisions/infra-charts.md`.

## 1. What a reader comes for

On one system: is any queue falling behind, and is it because more arrives or because less is acknowledged. That is Kafka's question, and its page answers it.

Across systems: is anything piling up, anywhere. Production answers that only by opening four pages in turn. **The Queues page is ours: the product has none.**

## 2. What is production's and what is ours

| | Production has | Ours |
|---|---|---|
| RabbitMQ | the list, a cluster, a queue, with every panel and column here | the order, the names |
| Amazon MQ | the list; a broker without Messages In per Minute or Connections; a queue with Queue Lag alone | those two panels; Messages In, Acknowledged and Consumers on a queue; the order, the names |
| Amazon MSK | the list, a cluster, a topic, with every panel and column here | the order, the names |
| Queues | nothing | all of it |

## 3. Screens

### 3.1 Queues: `/infrastructure?tab=queues`

1. Three cards, one line per cluster: Messages In per Minute, Total Lag, Topics and Queues.
2. Summary, the most lag first: System with its icon, Cluster / Broker (a link, with its line's colour), Nodes, Topics / Queues, Consumers, Messages In / min, Total Lag, which stays in view where the table has to scroll. Search by `system:` or `name:`; a system answers to the source list's name for it as well.
3. Lag by queue or topic: all fourteen in one stack, named `RabbitMQ · invoice-render`, each with a button that opens it.

The Summary is above the breakdown so that both the lines and the figures are on the first screen. Everything opens a page of the system it belongs to, and Back returns.

### 3.2 A system: `?tab=rabbitmq`, `?tab=aws-amq`, `?tab=aws-msk`

Three cards (Queues or Topics, Messages In per Minute, Total Lag) and a Summary with that system's columns.

### 3.3 A cluster or broker: `&section=…`

| | Stacks | Cards |
|---|---|---|
| RabbitMQ | Queue Lag, Messages In, Acknowledged, Dropped, Consumers | Nodes, Queues |
| Amazon MQ | Queue Lag, Messages In, Acknowledged, Consumers | CPU Used %, Memory Used, Disk Free, Queues, Connections |
| Amazon MSK | Consumer Group Lag, Messages In | the time estimate (a line a group), Network In and Out, CPU, Memory and Disk Used (a line or a layer a broker), Partitions, Under-replicated, Offline, Active Controllers, Brokers, Topics |

### 3.4 A queue or topic: `&section2=…`

The same readings for that one, as single charts. An MSK topic keeps its groups apart on the two lag charts.

An unknown name at either level says so and leads back, as on Kafka.

## 4. Data: `src/data/messageQueues.js`

Whole messages, minute by minute, counted back from now. A queue is given arrivals, drops and what waits; acknowledged is what is left:

`waits(k) = waits(k - 1) + in(k) - acknowledged(k) - dropped(k)`

The last hour is level, so Last 1 hour reads the same whenever a page is opened. Before it the queues follow the day's traffic, and never the payment-service incident.

| Last 1 hour | Nodes | Queues or topics | Readers | In / min | Lag |
|---|---|---|---|---|---|
| RabbitMQ `rabbitmq-prod` | 3 | 5 queues | 13 consumers | 165.55 | 71.05 |
| Amazon MSK `events-msk` | 3 | 4 topics | 4 groups | 239.75 | 34.57 |
| Amazon MQ `notifications-mq` | 1 | 3 queues | 6 consumers | 85.78 | 17.78 |
| Kafka `my-kafka-cluster` | 1 | 2 topics | 2 groups | 15.00 | 8.33 |

`invoice-render` has the most waiting (44.18): two consumers and slow work. `webhook-retries` is the only queue that drops a message, after its last retry.

## 5. Files

`src/data/messageQueues.js`; in `src/components/infra/`: `QueuesView`, `QueueSystemView`, `queueSystems.js` (what each system's pages hold), `StackPanel` and `infraStack.js` (Kafka's panel, shared), `queues.css`. The search fields are in `src/utils/tableQuery.js`, the addresses in `src/utils/route.js`. Tests: `messageQueues.test.js`, `InfraView.test.js`, `tableQuery.test.js`.
