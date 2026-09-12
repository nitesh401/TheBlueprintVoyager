window.CONTENT = window.CONTENT || {};
window.CONTENT.kafka = [
{
  slug: "kafka-core-concepts",
  title: "Core Concepts: Brokers, Topics, Partitions",
  tagline: "The physical and logical building blocks everything else in Kafka sits on.",
  md: `
## The pieces, and how they relate
- **Broker** — one Kafka server. A **cluster** is a group of brokers working
  together; production clusters typically run 3+ brokers for fault
  tolerance.
- **Topic** — a named, logical stream of messages (\`subscription-events\`,
  \`customer-updates\`). Purely a logical concept — the actual data lives in...
- **Partition** — each topic is split into one or more partitions, and each
  partition is an **ordered, append-only log**. A topic with 6 partitions has
  its data physically spread across (up to) 6 different brokers.
- **Offset** — a message's position within its partition — a simple,
  monotonically increasing integer, unique per partition (not unique across
  the whole topic).

\`\`\`
Topic: subscription-events (3 partitions)

Partition 0: [msg@0][msg@1][msg@2][msg@3] ...
Partition 1: [msg@0][msg@1][msg@2] ...
Partition 2: [msg@0][msg@1][msg@2][msg@3][msg@4] ...
\`\`\`

## Why partitions are the unit of both parallelism and ordering
Kafka guarantees **ordering only within a single partition**, never across
an entire topic. This is the single most important mental model to have
correct: if you need "all events for customer C-1029 processed in the order
they happened," every event for that customer must land in the **same**
partition — which is exactly what message keys are for (see below). Kafka
never reorders across partitions, and never gives you a global order across
a multi-partition topic.

Partitions are also the unit of **parallelism**: a consumer group can have
at most as many actively-consuming consumers as there are partitions — more
partitions means more possible parallel consumers, at the cost of weaker
ordering guarantees (only-within-partition, over a larger topic).

## Replication
Each partition is replicated across multiple brokers (\`replication.factor\`,
typically 3 in production) for fault tolerance. One replica is the
**leader** — all reads and writes for that partition go through it; the
others are **followers** that replicate the leader's log. If the leader's
broker dies, one of the in-sync followers is elected the new leader
automatically (via the cluster's controller).

## Retention — Kafka is a log, not a queue
Unlike a traditional message queue (where a consumed message is typically
removed), Kafka retains messages for a configured period (\`retention.ms\`,
often 7 days by default) or size limit, **regardless of whether any
consumer has read them**. Multiple, independent consumer groups can read the
same topic at their own pace, and a consumer can re-read old messages by
resetting its offset — this is fundamentally different from queue semantics
and is what makes Kafka usable as a system of record for event-driven
architectures, not just a transient message bus.
`
},
{
  slug: "kafka-producers",
  title: "Producers: Partitioning, Batching & Acknowledgment",
  tagline: "How a message actually gets from your code onto a partition, safely.",
  md: `
## Choosing a partition: keyed vs. unkeyed messages
\`\`\`java
producer.send(new ProducerRecord<>("subscription-events", "C-1029", eventPayload));
\`\`\`
When a **key** is provided (here, \`"C-1029"\`), Kafka hashes it and routes
every message with that key to the **same** partition, deterministically —
this is how you get per-key ordering (see the core-concepts note). Without a
key, the default partitioner distributes messages round-robin (in
"sticky"/batched fashion in modern clients) for even load spreading, with
no ordering guarantee across messages.

> Pick your key carefully: \`customerId\` gives you per-customer ordering but
> means one very active customer's events all land on one partition — a
> potential hotspot. There's a real trade-off between ordering guarantees
> and even load distribution; there's no key choice that maximizes both.

## acks — the durability/latency trade-off
\`\`\`java
Properties props = new Properties();
props.put(ProducerConfig.ACKS_CONFIG, "all");   // "0", "1", or "all"
\`\`\`
| \`acks\` | Behavior | Trade-off |
|---|---|---|
| \`0\` | Fire and forget — producer doesn't wait for any acknowledgment | Fastest, but silent data loss on any failure |
| \`1\` | Wait for the partition **leader** to write the message | Reasonable default for many cases — but data can still be lost if the leader dies before followers replicate it |
| \`all\` (\`-1\`) | Wait for **all in-sync replicas** to acknowledge | Strongest durability guarantee; higher latency |

For anything where losing a message is unacceptable (financial events,
subscription state changes), \`acks=all\` combined with
\`min.insync.replicas >= 2\` is the standard production configuration — it
means a write isn't considered successful until at least 2 replicas (not
just the leader) have it.

## Batching — throughput vs. latency
Producers don't send one message per network call by default — they batch
messages destined for the same partition and send them together, controlled
by:
- \`batch.size\` — max bytes to batch before sending.
- \`linger.ms\` — how long to wait, hoping more messages arrive to batch
  together, before sending what's accumulated so far. \`linger.ms=0\`
  (default) sends almost immediately; a small nonzero value (5–20ms) trades
  a little latency for meaningfully higher throughput under load, since
  larger batches amortize network overhead.

## Idempotent producer — exactly-once on the producer side
\`\`\`java
props.put(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, true);
\`\`\`
Without this, a producer retry after a network timeout (where the broker
actually *did* receive the message, but the ack was lost) can create a
duplicate. With idempotence enabled, Kafka assigns each producer a unique ID
and sequence number per partition, and the broker deduplicates retried
sends automatically — this is a prerequisite for Kafka transactions and is
recommended "on" by default in modern Kafka versions.
`
},
{
  slug: "kafka-consumers",
  title: "Consumers, Consumer Groups & Offset Management",
  tagline: "How multiple instances of a service share the work of reading a topic.",
  md: `
## Consumer groups — the unit of parallel, coordinated consumption
Every consumer belongs to a **consumer group** (\`group.id\`). Kafka
guarantees that within one group, **each partition is consumed by exactly
one consumer at a time** — this is how you scale out consumption: run more
instances of your service (each an independent consumer in the same group),
and Kafka automatically divides the topic's partitions among them.

\`\`\`
Topic: subscription-events, 6 partitions
Consumer group "subscription-processor", 3 instances running:

Instance A: partitions 0, 1
Instance B: partitions 2, 3
Instance C: partitions 4, 5
\`\`\`
Scale to 6 instances and each gets exactly one partition — scale beyond 6
and the extra instances sit idle, since a partition can't be split across
consumers within the same group. **This is why partition count is a
capacity-planning decision made up front** — it caps your maximum
consumption parallelism for that topic, and increasing partition count
later doesn't reorder existing data but does change which partition future
keyed messages land on.

## Multiple groups reading the same topic independently
\`\`\`
subscription-events topic
  ├── consumer group "subscription-processor" → writes to the subscription DB
  └── consumer group "audit-logger"          → writes every event to an audit log
\`\`\`
Both groups read the full topic, completely independently, each tracking
its own offset position — this is the mechanism that makes Kafka function
like the Observer pattern (see the design-patterns section) across service
boundaries: the producer doesn't know or care how many groups are
listening.

## Offset commit strategies
- **Auto-commit** (\`enable.auto.commit=true\`, the default) — offsets are
  committed periodically in the background, regardless of whether
  processing actually succeeded. Simple, but risks **message loss**: if the
  consumer crashes after an offset auto-commits but before processing
  actually finished, that message is effectively skipped on restart.
- **Manual commit** — commit the offset explicitly, only after successful
  processing:
\`\`\`java
@KafkaListener(topics = "subscription-events", groupId = "subscription-processor")
public void consume(ConsumerRecord<String, SubscriptionEvent> record, Acknowledgment ack) {
    subscriptionService.process(record.value());
    ack.acknowledge();   // only commits after processing succeeds
}
\`\`\`
\`\`\`yaml
spring:
  kafka:
    listener:
      ack-mode: manual_immediate
\`\`\`

## At-least-once is the natural default — and why idempotent processing matters
Manual-commit-after-processing gives you **at-least-once** delivery: if the
consumer crashes after processing but before committing the offset, it will
re-process that message after restart — never lost, but possibly duplicated.
This is why consumer-side idempotency (see the delivery-semantics note)
isn't optional in most real systems; it's the other half of what makes
at-least-once delivery safe to build on.

## Rebalancing
When a consumer joins or leaves a group (deploy, crash, scale event),
Kafka **rebalances** — reassigning partitions among the remaining
consumers. During a rebalance, consumption pauses briefly for the affected
partitions. Modern "cooperative sticky" rebalancing (vs. the older
"eager" strategy) minimizes disruption by only reassigning the partitions
that actually need to move, rather than revoking everything and
reassigning from scratch.
`
},
{
  slug: "kafka-delivery-semantics",
  title: "Delivery Semantics: At-Most-Once, At-Least-Once, Exactly-Once",
  tagline: "What Kafka actually guarantees, and where idempotency has to pick up the rest.",
  md: `
## The three semantics
- **At-most-once** — a message is delivered zero or one times; never
  duplicated, but can be silently lost. Happens with auto-commit-before-
  processing (offset committed, then a crash before processing completes).
- **At-least-once** — a message is delivered one or more times; never lost,
  but can be duplicated. The standard, recommended default (commit offset
  *after* successful processing — see the consumers note) for most systems.
- **Exactly-once** — each message affects the downstream system's state
  exactly once, with no loss and no duplication, from the consumer's
  external point of view.

## "Exactly-once" is genuinely hard, and worth being precise about
Kafka's **Exactly-Once Semantics (EOS)** does exist and is real — but it
guarantees exactly-once **within the Kafka ecosystem itself**: an idempotent
producer plus Kafka transactions can guarantee that a
consume-transform-produce pipeline (read from topic A, write to topic B)
happens exactly once, atomically, even across broker failures. It does
**not** automatically make an arbitrary side effect (writing to a Postgres
database, calling a REST API) exactly-once — those need their own
idempotency handling, because there's no way for Kafka to make an external
system's write transactional with its own offset commit.

## Kafka transactions — atomic read-process-write
\`\`\`java
producer.initTransactions();
try {
    producer.beginTransaction();
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(100));
    for (ConsumerRecord<String, String> record : records) {
        producer.send(new ProducerRecord<>("processed-events", record.key(), transform(record.value())));
    }
    producer.sendOffsetsToTransaction(currentOffsets(records), consumer.groupMetadata());
    producer.commitTransaction();   // consuming, producing, AND the offset commit are now atomic together
} catch (Exception e) {
    producer.abortTransaction();
}
\`\`\`
This is the mechanism behind Kafka Streams' \`exactly_once_v2\` processing
guarantee — it's built on exactly this transactional consume-produce
pattern under the hood.

## The practical answer: idempotent consumers
Because most real pipelines eventually write to *something* outside Kafka
(a database, an external API), the pragmatic, universally-applicable
approach is: **design for at-least-once delivery, and make the consumer's
side effect idempotent** so a duplicate delivery is harmless.
\`\`\`java
@KafkaListener(topics = "subscription-events")
public void consume(SubscriptionEvent event) {
    // idempotent by design: re-processing the same eventId is a safe no-op
    if (processedEventRepository.existsById(event.getEventId())) {
        return;
    }
    subscriptionService.applyEvent(event);
    processedEventRepository.save(new ProcessedEvent(event.getEventId()));
}
\`\`\`
Alternatively, design the write itself to be naturally idempotent — an
\`UPSERT\` keyed by the event's own ID rather than an \`INSERT\`, or a
\`SET status = 'ACTIVE'\` update rather than an increment, achieves the same
safety without a separate dedup table.

## Where this connects to the Outbox pattern
The transactional outbox pattern (see the microservice-patterns section)
solves the *producer*-side half of end-to-end exactly-once-feeling
behavior — guaranteeing an event is published if and only if the related
DB write committed. Idempotent consumption is the *consumer*-side half.
Together, they're how real systems achieve effectively-exactly-once
processing without relying on Kafka's own EOS covering an external database.
`
},
{
  slug: "kafka-streams",
  title: "Kafka Streams Basics",
  tagline: "Stream processing as a library, not a separate cluster to run.",
  md: `
## What makes it different from Flink/Spark Streaming
Kafka Streams is a **Java library**, not a separate processing cluster —
you embed it directly in your Spring Boot application, and it scales the
same way your consumer groups do: run more instances, get more processing
parallelism, no separate stream-processing infrastructure to deploy and
operate. For teams already running Kafka and comfortable with Spring Boot,
that operational simplicity is the main draw over standing up a full
Flink/Spark cluster.

## The core abstractions: KStream and KTable
- **\`KStream<K, V>\`** — an unbounded stream of independent events (an
  append-only log view — every record is a distinct event, like
  "SubscriptionCreated" happening at a point in time).
- **\`KTable<K, V>\`** — a changelog view — the **latest value per key**
  (an update view — like "current status of subscription C-1029," where a
  new record for the same key replaces, not appends to, the prior one).

The same underlying Kafka topic can be interpreted either way depending on
what your processing logic needs — this stream/table duality is the
conceptual core of Kafka Streams.

## A simple topology
\`\`\`java
@Bean
public KStream<String, SubscriptionEvent> processSubscriptionEvents(StreamsBuilder builder) {
    KStream<String, SubscriptionEvent> stream = builder.stream("subscription-events");

    stream
        .filter((key, event) -> event.getStatus() == SubscriptionStatus.ACTIVE)
        .mapValues(event -> enrich(event))
        .to("active-subscriptions-enriched");

    return stream;
}
\`\`\`

## Stateful operations: aggregation with a KTable
\`\`\`java
KTable<String, Long> activeCountByRegion = builder
    .stream("subscription-events", Consumed.with(Serdes.String(), subscriptionEventSerde))
    .filter((k, event) -> event.getStatus() == SubscriptionStatus.ACTIVE)
    .groupBy((k, event) -> event.getRegion(), Grouped.with(Serdes.String(), subscriptionEventSerde))
    .count();   // continuously-updated count per region, backed by local state + a changelog topic
\`\`\`
Stateful operations (\`count\`, \`aggregate\`, joins) are backed by an embedded
**state store** (RocksDB by default) local to each instance, which is
itself continuously backed up to a Kafka **changelog topic** — so if an
instance crashes, its state is rebuilt from the changelog on another
instance rather than lost, without you managing that recovery logic
yourself.

## Windowing
For "count events per region, per 5-minute window" style aggregations:
\`\`\`java
.windowedBy(TimeWindows.ofSizeWithNoGrace(Duration.ofMinutes(5)))
\`\`\`
Tumbling (fixed, non-overlapping), hopping (fixed, overlapping), and
session windows (gap-based, variable length) cover most real-time
aggregation needs without external state management.

## When Kafka Streams is (and isn't) the right tool
Reach for it for **in-Kafka, in-application** transformations, filtering,
enrichment, and aggregation that stay within the JVM/Spring Boot ecosystem.
For heavier cross-system orchestration, complex windowed joins across many
high-volume streams, or non-JVM processing requirements, a dedicated engine
like Flink is usually the better fit — Kafka Streams trades some of that
power for dramatically simpler operations.
`
},
{
  slug: "schema-registry",
  title: "Schema Registry & Avro",
  tagline: "Keeping producers and consumers from breaking each other as message formats evolve.",
  md: `
## The problem with raw JSON on a topic
Kafka itself doesn't care what's in a message — it's just bytes. Without a
shared, enforced schema, nothing stops a producer from renaming a field, or
changing its type, and silently breaking every consumer that deserializes
that topic — often not discovered until a consumer throws a parsing
exception in production, well after the breaking change was deployed.

## What a schema registry adds
A **Schema Registry** (Confluent Schema Registry is the most common) stores
versioned schemas (typically **Avro**, though Protobuf and JSON Schema are
also supported) for each topic, and enforces **compatibility rules** on
every new schema version a producer tries to register — rejecting changes
that would break existing consumers, *before* a bad message ever reaches
the topic.

\`\`\`
// SubscriptionEvent.avsc — schema definition
{
  "type": "record",
  "name": "SubscriptionEvent",
  "fields": [
    { "name": "subscriptionId", "type": "string" },
    { "name": "customerId", "type": "string" },
    { "name": "status", "type": "string" },
    { "name": "seatCount", "type": ["null", "int"], "default": null }
  ]
}
\`\`\`

## Compatibility modes
| Mode | Allows |
|---|---|
| \`BACKWARD\` | New schema can read data written with the old schema (safe to upgrade consumers first) |
| \`FORWARD\` | Old schema can read data written with the new schema (safe to upgrade producers first) |
| \`FULL\` | Both — safest, most restrictive |
| \`NONE\` | No checking — not recommended for shared topics |

\`BACKWARD\` compatibility (the most common default) is what makes **adding
an optional field with a default value** safe, but **removing or renaming a
required field, or changing a field's type**, unsafe — the registry
enforces exactly this distinction automatically, rejecting the breaking
change at registration time rather than at runtime in some consumer months
later.

## Spring Boot + Avro producer/consumer
\`\`\`yaml
spring:
  kafka:
    producer:
      value-serializer: io.confluent.kafka.serializers.KafkaAvroSerializer
    consumer:
      value-deserializer: io.confluent.kafka.serializers.KafkaAvroDeserializer
    properties:
      schema.registry.url: http://schema-registry:8081
\`\`\`
With Avro's Maven/Gradle plugin generating Java classes from \`.avsc\` files
at build time, producer and consumer code work with strongly-typed,
generated classes (\`SubscriptionEvent\`) rather than hand-parsed JSON —
schema mismatches become **compile-time or registration-time** errors
instead of runtime deserialization failures discovered in production.

## Why this matters more in microservices than it seems to
A shared Kafka topic is effectively a **contract between teams**, the same
way a REST API is — except without a schema registry, there's no equivalent
of API versioning or a contract test catching a breaking change before
deployment. In an organization with many independent teams producing and
consuming the same topics, schema registry compatibility checking is often
the only automated guardrail preventing one team's change from silently
breaking another team's consumer.
`
},
{
  slug: "dead-letter-queue",
  title: "Dead Letter Queue (DLQ) Pattern",
  tagline: "What to do with a message that keeps failing, so it doesn't block everything behind it.",
  md: `
## The problem
Because Kafka partitions are strictly ordered, and a consumer typically
processes messages in offset order within a partition, one **poison
message** (malformed payload, a business rule the consumer can't satisfy,
a bug triggered by unusual input) that fails processing and gets retried
indefinitely can **block every message behind it in that partition** —
consumption on that partition effectively halts.

## The pattern
After a bounded number of retry attempts fail, route the failing message to
a separate **dead letter topic** instead of retrying forever, and let
consumption continue past it. The DLQ becomes a holding area for messages
that need manual inspection, a code fix, or a later reprocessing attempt —
rather than a silent block on the main pipeline.

\`\`\`java
@Bean
public DefaultErrorHandler errorHandler(KafkaTemplate<String, Object> template) {
    var recoverer = new DeadLetterPublishingRecoverer(template,
        (record, ex) -> new TopicPartition(record.topic() + ".DLT", record.partition()));

    var errorHandler = new DefaultErrorHandler(recoverer,
        new FixedBackOff(1000L, 3));   // retry 3 times, 1s apart, then send to DLT

    errorHandler.addNotRetryableExceptions(ValidationException.class); // fail fast, don't waste retries
    return errorHandler;
}
\`\`\`
\`\`\`java
@KafkaListener(topics = "subscription-events")
public void consume(SubscriptionEvent event) {
    subscriptionService.process(event);  // exceptions here are caught by the errorHandler above
}
\`\`\`

## Distinguishing retryable from non-retryable failures
Not every failure deserves the same treatment:
- **Transient** (a downstream timeout, a temporary DB connection issue) —
  worth retrying, ideally with backoff.
- **Permanent** (a malformed payload that will never deserialize
  correctly, a business-rule violation that reprocessing won't fix) —
  retrying is pointless and just delays the inevitable DLQ landing; fail
  fast and route straight to the DLQ.

Getting this distinction right (as in the \`addNotRetryableExceptions\` call
above) matters for throughput — retrying a permanently-broken message 3
times before giving up wastes processing capacity that could be serving
the healthy messages behind it.

## What actually happens to messages in the DLQ
A DLQ is a holding pen, not a solution by itself — it needs an operational
process behind it:
- **Alerting** — a monitor on DLQ topic depth/rate so a spike in failures
  gets noticed quickly, not discovered days later.
- **Inspection tooling** — a way for an engineer to see what's in the DLQ
  and why it failed (the recoverer above can attach exception details as
  message headers for exactly this reason).
- **Reprocessing** — once the root cause is fixed, a way to replay DLQ
  messages back through the original pipeline — often as simple as a small
  admin tool that re-publishes DLQ messages to the original topic.

## DLQ vs. simply logging and dropping
Logging and discarding a failed message is tempting for its simplicity, but
it's silent, permanent data loss with no recovery path — for the same class
of business event (subscription changes, financial transactions) where you'd
never accept dropping a database write, dropping a Kafka message on failure
deserves the same scrutiny. A DLQ costs a little more infrastructure for a
recoverable, observable failure path instead.
`
},
{
  slug: "spring-kafka-integration",
  title: "Apache Kafka in Spring Boot (Spring Kafka)",
  tagline: "The producer/consumer wiring you'll actually write in a real service.",
  md: `
## Producer configuration and use
\`\`\`yaml
spring:
  kafka:
    bootstrap-servers: kafka-broker-1:9092,kafka-broker-2:9092
    producer:
      key-serializer: org.apache.kafka.common.serialization.StringSerializer
      value-serializer: org.springframework.kafka.support.serializer.JsonSerializer
      acks: all
      properties:
        enable.idempotence: true
        retries: 3
\`\`\`
\`\`\`java
@Service
@RequiredArgsConstructor
public class SubscriptionEventPublisher {
    private final KafkaTemplate<String, SubscriptionCreatedEvent> kafkaTemplate;

    public void publish(SubscriptionCreatedEvent event) {
        kafkaTemplate.send("subscription-events", event.getCustomerId(), event) // key = customerId, for per-customer ordering
            .whenComplete((result, ex) -> {
                if (ex != null) {
                    log.error("Failed to publish subscription event {}", event.getSubscriptionId(), ex);
                } else {
                    log.debug("Published to partition {} offset {}",
                        result.getRecordMetadata().partition(), result.getRecordMetadata().offset());
                }
            });
    }
}
\`\`\`

## Consumer configuration and use
\`\`\`yaml
spring:
  kafka:
    consumer:
      group-id: subscription-processor
      key-deserializer: org.apache.kafka.common.serialization.StringDeserializer
      value-deserializer: org.springframework.kafka.support.serializer.JsonDeserializer
      properties:
        spring.json.trusted.packages: com.company.subscription.events
      auto-offset-reset: earliest   # where to start if this consumer group has no committed offset yet
    listener:
      ack-mode: manual_immediate
      concurrency: 3   # number of consumer threads in this instance — capped by partition count
\`\`\`
\`\`\`java
@Component
@RequiredArgsConstructor
public class SubscriptionEventListener {

    @KafkaListener(topics = "subscription-events", groupId = "subscription-processor")
    public void onSubscriptionEvent(SubscriptionCreatedEvent event, Acknowledgment ack) {
        try {
            subscriptionProjectionService.apply(event);
            ack.acknowledge();
        } catch (Exception e) {
            log.error("Failed processing subscription event {}", event.getSubscriptionId(), e);
            throw e;  // let the configured DefaultErrorHandler's retry/DLQ logic take over
        }
    }
}
\`\`\`

## \`auto-offset-reset\` — the setting that determines "what happens on day one"
This only matters when a consumer group has **no previously committed
offset** for a partition (a brand-new consumer group, or one whose committed
offsets have expired past retention):
- \`earliest\` — start from the beginning of the topic's retained history.
  Typical for a new service that needs to build up state from all
  historical events.
- \`latest\` — start from now, ignoring everything published before the
  consumer first connects. Typical for pure "notify me of new things"
  consumers that don't care about history.

## Testing Kafka integration
As covered in the Spring Boot testing note, prefer **Testcontainers' Kafka
module** over an embedded in-memory broker for integration tests — it
exercises the real Kafka protocol and catches serialization/partitioning
issues an embedded fake might not:
\`\`\`java
@Container
static KafkaContainer kafka = new KafkaContainer(DockerImageName.parse("confluentinc/cp-kafka:7.6.0"));
\`\`\`
`
},
];
