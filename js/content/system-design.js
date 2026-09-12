window.CONTENT = window.CONTENT || {};
window.CONTENT.systemdesign = [
{
  slug: "url-shortener",
  title: "Case Study: URL Shortener",
  tagline: "The classic warm-up problem — simple on the surface, a good vehicle for ID generation and caching.",
  md: `
## Requirements
**Functional:** shorten a long URL into a short code; redirect a short code
to its original URL; (optionally) custom aliases and expiration.
**Non-functional:** very read-heavy (redirects vastly outnumber creations,
often 100:1 or more); redirects must be low-latency; short codes must be
unique; the system should tolerate the occasional creation failure far more
than a redirect failure — a broken "create" is an inconvenience, a broken
"redirect" breaks every link already shared.

## Estimation (rough numbers, stated explicitly)
Assume 100M new URLs/month and a 100:1 read:write ratio → ~10B redirects/month.
- Writes/sec ≈ 100M / (30×24×3600) ≈ ~40/sec — trivial.
- Reads/sec ≈ 4,000/sec average, several times that at peak — this is the
  number that actually drives the design (caching, read replicas).
- Storage: 100M URLs/month × ~500 bytes/record × 12 months × (say) 5 years
  retention ≈ ~3TB — easily fits a single well-indexed database; storage
  volume is not the bottleneck here, read throughput is.

## Short code generation — the core design decision
- **Base62 encode an auto-incrementing ID** — simplest, guarantees
  uniqueness for free (the DB's own ID sequence), produces short, predictable
  codes. Downside: a single, centralized ID generator is a bottleneck and
  single point of contention at scale, and sequential codes are guessable/
  enumerable (someone can iterate all your short URLs).
- **Pre-generated random codes, held in a pool** — a background job
  generates and stores unused random Base62 codes ahead of demand; each
  create request just claims one atomically. Removes the write-time
  bottleneck of computing a code, at the cost of running that pre-generation
  pipeline.
- **Hash the long URL (e.g., first 7 chars of a Base62-encoded MD5)** —
  no coordination needed, but collisions are possible and need a
  detect-and-retry-with-a-salt strategy, adding complexity back in.

A pre-generated pool is the approach that scales best under high write
concurrency without a shared counter bottleneck, and is what most real
large-scale URL shorteners converge on.

## High-level architecture
\`\`\`
[Client] → [API Gateway] → [Shortener Service] → [Cache (Redis)] → [Database]
                                    │
                                    └─ cache-aside: check Redis first on redirect;
                                       on a miss, read DB and populate the cache
\`\`\`
Given the read-heavy profile, a cache-aside strategy in front of the
database is the single highest-leverage design decision — a well-tuned
cache can absorb the overwhelming majority of redirect traffic, leaving the
database to handle cache misses and all writes.

## Database choice
A relational database (short_code → long_url, both indexed) is perfectly
sufficient at almost any realistic scale for this problem — this doesn't
need a specialized NoSQL store. If scale eventually outgrows a single
instance, sharding by short code's hash (see Sharding & Partitioning) is
straightforward since lookups are always by exact short code, never a range
scan.

## The redirect itself: 301 vs. 302
- **301 (permanent redirect)** — browsers and CDNs may cache it, meaning
  subsequent visits from the same browser skip your server entirely
  (lower load, but you also lose the ability to update analytics/click
  counts on cached redirects, and can't easily point the code elsewhere
  later).
- **302 (temporary redirect)** — always hits your server, letting you track
  every click and change the destination freely, at the cost of higher load.

Most production URL shorteners use 302, specifically to retain click
analytics — the "permanent" semantics of 301 actively work against a
common business requirement (tracking usage) for this particular case.

## Trade-offs worth naming out loud in an interview
Cache-aside means a freshly-created URL might briefly 404 on a redirect if
a read reaches a cache instance before the write is visible — usually
acceptable for a "just created it" edge case, but worth acknowledging as an
explicit, accepted trade-off rather than an oversight.
`
},
{
  slug: "rate-limiter-design",
  title: "Case Study: Distributed Rate Limiter",
  tagline: "Enforcing a limit correctly when the enforcement itself has to happen across many service instances.",
  md: `
## Requirements
**Functional:** limit each client (by API key, user ID, or IP) to N
requests per time window; reject requests over the limit with a clear
signal.
**Non-functional:** the limiter itself must add minimal latency (it sits on
the hot path of every request); it must work correctly across **many
instances of the rate-limited service running concurrently** — this is what
makes it a distributed-systems problem rather than a simple in-process
counter.

## Why an in-memory counter per instance is wrong
If each of 10 service instances tracks its own local counter, a client
routed round-robin across all 10 could send 10x the intended limit
(N requests to *each* instance) before any single instance's counter would
reject them — the limiter needs **shared, centralized state** that every
instance checks against.

## Algorithm choice (see the Rate Limiting pattern note for the fuller
comparison) — **token bucket** is the standard choice here: it allows
reasonable short bursts while enforcing a steady average rate, and its
state (current token count + last refill timestamp) is compact and cheap to
store and update atomically.

## Centralized store: Redis, with an atomic operation
The correctness-critical detail is that "read current count, check limit,
increment" must happen **atomically** — doing those as three separate Redis
calls from concurrent instances creates a race condition where multiple
instances can all read the same under-limit count simultaneously and all
allow the request through, exceeding the intended limit. A Lua script
executed atomically in Redis (or Redis's own \`INCR\` + \`EXPIRE\` combined
carefully) is the standard fix:
\`\`\`lua
-- executed atomically on the Redis server, not as separate round-trips
local current = redis.call('GET', KEYS[1])
if current and tonumber(current) >= tonumber(ARGV[1]) then
    return 0  -- over limit, reject
end
redis.call('INCR', KEYS[1])
redis.call('EXPIRE', KEYS[1], ARGV[2])
return 1  -- allowed
\`\`\`

## High-level architecture
\`\`\`
[Client] → [API Gateway w/ rate-limit filter] → checks Redis (atomic Lua script) → [Backend Services]
                                                        │
                                             one shared, centralized Redis
                                             (or Redis Cluster, sharded by client key)
\`\`\`
Enforcing the limit at the **gateway**, once, rather than duplicating rate
limiting logic in every downstream service, is the same reasoning behind
the API Gateway pattern generally: a single, consistent policy enforcement
point.

## Scaling the limiter itself
At very high request volume, even Redis can become a bottleneck if every
single request hits the same key. Two common mitigations:
- **Shard Redis** by client key (hash the API key to pick a shard) — spreads
  load, at the cost of resharding complexity if the client base changes
  shape significantly (see Sharding & Partitioning).
- **Approximate, locally-cached limiting** — each gateway instance
  maintains a local estimate and only syncs with Redis periodically,
  trading strict accuracy (a client might briefly exceed the limit slightly)
  for far lower Redis load — a deliberate accuracy/throughput trade-off
  that's often acceptable for rate limiting specifically, since the
  consequence of slight overshoot is much less severe than, say, an
  overdraft in a financial system.

## What to return on rejection
\`429 Too Many Requests\` with a \`Retry-After\` header (see the Rate Limiting
pattern note) — this is a small detail that's easy to skip in a design
discussion but genuinely matters: it's what lets well-behaved clients back
off correctly instead of retrying immediately into the same limit.
`
},
{
  slug: "notification-system-design",
  title: "Case Study: Notification System",
  tagline: "Fan-out across channels (email/SMS/push), reliability, and user preferences.",
  md: `
## Requirements
**Functional:** send notifications via multiple channels (email, SMS, push);
respect per-user channel preferences and opt-outs; support both
transactional (password reset — must be near-real-time) and bulk/marketing
(weekly digest — can tolerate delay) notifications.
**Non-functional:** must not lose a transactional notification; must not
overwhelm a downstream provider (SMS/email gateways have their own rate
limits); must handle a provider being temporarily down without losing
queued notifications.

## Why this is an async, queue-based design, not a synchronous call chain
A calling service (say, SubscriptionService, when an subscription is
approved) shouldn't block its own response waiting for an email provider to
confirm delivery — that couples SubscriptionService's availability and
latency to the email provider's. Instead, the caller publishes a
**notification request event** and returns immediately; the notification
system consumes it asynchronously.

## High-level architecture
\`\`\`
[Subscription Service] → publishes "SendNotification" event → [Kafka topic]
                                                                    │
                                                          [Notification Service]
                                                                    │
                                     ┌──────────────┬───────────────┼───────────────┐
                                     ▼              ▼               ▼               
                          [User Preference    [Template          [Channel Router]  
                            Lookup]             Rendering]              │
                                                                ┌────────┼────────┐
                                                                ▼        ▼        ▼
                                                          [Email Queue][SMS Queue][Push Queue]
                                                                │        │        │
                                                                ▼        ▼        ▼
                                                          [Email       [SMS       [Push
                                                           Provider]    Provider]  Provider]
\`\`\`
Kafka as the entry point (rather than a direct synchronous REST call from
every producing service) gives natural buffering — if the Notification
Service or a downstream provider is temporarily slow, events queue up in
Kafka rather than backing up or timing out the calling services, and
Kafka's retention means nothing is lost while the consumer catches up.

## Per-channel queues, and why they're separate
Splitting into per-channel queues after routing (rather than one shared
queue for everything) means a slow or down SMS provider only backs up SMS
delivery — email and push continue unaffected. This is the same reasoning
as the Bulkhead pattern, applied to notification channels specifically.

## Reliability: at-least-once delivery + idempotency
Given Kafka's at-least-once delivery model (see the Kafka delivery-
semantics note), the notification worker needs to be idempotent — track a
unique notification ID and check "have I already sent this" before calling
the provider, so a consumer retry after a crash doesn't double-send an
email. For a *transactional* notification specifically (password reset,
payment confirmation), duplicate delivery is a much smaller problem than
lost delivery — so idempotent-at-least-once is exactly the right trade-off
here, versus a system where duplicates would be actively harmful.

## User preferences and rate limiting per user
A preference service (checked before routing) determines which channels a
user has opted into — and a per-user rate limit (see the Rate Limiter case
study) on non-transactional notifications prevents a bug or bulk-campaign
misconfiguration from spamming one user with dozens of pushes in a short
window.

## Provider failure handling
Wrap each provider call in a circuit breaker with retry + a dead letter
queue for messages that exhaust retries (see both the Circuit Breaker and
Dead Letter Queue pattern notes) — a provider outage should degrade
gracefully (queue and retry, alert on DLQ growth) rather than lose
notifications or cascade failures back into the queueing layer.
`
},
{
  slug: "distributed-cache-design",
  title: "Case Study: Distributed Cache",
  tagline: "Building (or reasoning about) something like Redis — consistent hashing, eviction, and cache invalidation.",
  md: `
## Requirements
**Functional:** \`get(key)\`/\`set(key, value, ttl)\` with sub-millisecond
latency; data spread across many nodes since the working set exceeds one
machine's memory.
**Non-functional:** high availability (a node failure shouldn't lose all
data mapped to it); even load distribution across nodes; the ability to add
or remove nodes without a massive, disruptive data reshuffle.

## Partitioning: why plain hash-mod-N breaks on scale-out
\`hash(key) % N\` seems like the obvious partitioning scheme, but changing
\`N\` (adding or removing a node — which happens constantly in a system
designed for elastic scaling) changes almost **every** key's assigned node
at once, since the modulus itself changed — meaning nearly the entire cache
gets invalidated and re-populated from the source of truth simultaneously,
a massive, self-inflicted load spike right when you're trying to scale.

## Consistent hashing — the standard fix
Map both nodes and keys onto the same hash ring (a circular hash space);
each key belongs to the first node found walking clockwise from its
position on the ring.
\`\`\`
       Node A (hash: 15)
      /                \\
Key "customer-1029"      Node D (hash: 240)
(hash: 40) → belongs         │
to Node D (next node    Node B (hash: 100)
clockwise)                    │
                          Node C (hash: 180)
\`\`\`
When a node is added or removed, **only the keys between it and its
predecessor on the ring** need to move — typically ~1/N of all keys, not
nearly all of them. **Virtual nodes** (each physical node mapped to many
points on the ring, not just one) smooth out load distribution further,
since a single physical node landing in a sparse region of the ring
otherwise risks getting a disproportionate share of keys.

## Replication for availability
Each key is typically replicated to the next 1–2 nodes clockwise on the
ring from its primary — if the primary node fails, a replica can serve
reads (and be promoted) without data loss for that key. This is the same
leader/replica structure as Kafka partition replication, applied to cache
shards instead of log partitions.

## Eviction policies — what happens when memory fills up
| Policy | Behavior |
|---|---|
| **LRU** (Least Recently Used) | Evict the key that hasn't been accessed in the longest time — the most common default, works well for typical access patterns |
| **LFU** (Least Frequently Used) | Evict the key accessed least often overall — better than LRU when popularity is stable and a few keys are consistently hot |
| **TTL-based** | Evict purely by expiration time, regardless of access pattern — simple, predictable, good for data with a natural freshness window |

## Cache invalidation strategies (the genuinely hard CS problem here)
- **Cache-aside** (used in the URL Shortener case study) — application code
  checks cache, falls back to source of truth on miss, populates cache.
  Simple, but the cache can go stale until TTL expiry or an explicit evict.
- **Write-through** — every write goes to the cache and the source of truth
  together, synchronously — cache is always consistent, at the cost of
  write latency (waiting on both).
- **Write-behind** — write to the cache immediately, asynchronously flush
  to the source of truth later — lowest write latency, but a cache node
  failure before flush can lose data, so this needs careful durability
  design (e.g., a write-ahead log) to be safe for anything but disposable
  data.

## The hot-key problem
Consistent hashing distributes keys evenly on average, but a single very
popular key (a viral piece of content, a frequently-polled status) can still
overwhelm the one node/replica set that owns it, regardless of how well the
rest of the keyspace is balanced. Mitigations: replicate especially hot
keys to *additional* nodes beyond the normal replication factor, or cache
that specific hot value at the **application layer** (a small local
in-process cache) in front of the distributed cache entirely, trading a
short staleness window for removing that key's traffic from the shared
cache altogether.
`
},
{
  slug: "ecommerce-order-saga",
  title: "Case Study: E-Commerce Order Processing (Saga in Practice)",
  tagline: "A worked example tying together Saga, Outbox, and CQRS for a multi-service checkout flow.",
  md: `
## Requirements
**Functional:** place an order → reserve inventory → charge payment →
schedule shipment; if any step fails, everything already done must be
undone (no charged-but-uncancelled orders, no reserved-but-unpaid
inventory).
**Non-functional:** each concern (orders, inventory, payment, shipping) is
owned by its own service with its own database (see Database per Service) —
so a single ACID transaction across all four is architecturally off the
table, making this a textbook fit for the Saga pattern.

## Why orchestration over choreography here
With four services and meaningful conditional branching (what happens on a
payment decline vs. an inventory shortage are genuinely different recovery
paths), an **orchestrated** saga (see the Saga pattern note for the full
choreography-vs-orchestration comparison) is the better fit — it keeps the
whole "what happens in what order, and what undoes what" logic visible in
one place, rather than scattered as implicit reactions across four
services' event listeners.

## The happy path
\`\`\`
OrderSagaOrchestrator.placeOrder(orderRequest):
  1. OrderService.createOrder(PENDING)              → order created, awaiting payment
  2. InventoryService.reserveStock(items)           → stock held, not yet decremented permanently
  3. PaymentService.charge(amount)                  → payment captured
  4. InventoryService.confirmReservation()          → stock permanently decremented
  5. ShippingService.scheduleShipment()             → shipment created
  6. OrderService.markComplete()                    → order status → COMPLETED
\`\`\`

## The failure path — compensating transactions in reverse order
If step 3 (payment) fails:
\`\`\`
  Compensate step 2: InventoryService.releaseReservation()   → held stock returned to available pool
  Compensate step 1: OrderService.markFailed("PAYMENT_DECLINED")
\`\`\`
Note that compensation only needs to undo the steps that **already
succeeded** — steps 4–6 never ran, so there's nothing to compensate for
them. This is why the orchestrator needs to track saga progress explicitly
(the Memento-pattern-like snapshot discussed in the design-patterns
section) — it needs to know exactly which steps committed in order to
compensate only those, in reverse order.

## Reliable event publishing: the Outbox pattern in this flow
Each step's local database write and its "step completed" event publish
need to be atomic together (see the Outbox pattern note) — if
\`InventoryService.reserveStock()\` commits its reservation but then fails to
notify the orchestrator (a network blip), the orchestrator would wait
indefinitely (or time out) not knowing whether the reservation actually
happened. The outbox pattern closes exactly this gap: the reservation and
the "ReservationCompleted" event are written in one local transaction,
guaranteeing the event fires if and only if the reservation really
committed.

## Timeout and stuck-saga handling
A real orchestrator needs an answer for "what if a downstream service never
responds" — not just explicit failure. A per-step timeout that triggers
automatic compensation (treating "no response in N seconds" the same as an
explicit failure) prevents an order from being stuck in \`PENDING\` forever,
silently holding reserved inventory that never gets released.

## Read model: CQRS for order status
Customers checking "where's my order" shouldn't need a query that joins
across Order, Inventory, Payment, and Shipping services live, on every
request — that's slow and creates a hard dependency on every service being
up just to show a status page. Instead (see the CQRS pattern note), the
orchestrator publishes status-change events as the saga progresses, and a
separate, denormalized **order-status read model** is built and kept
updated from those events — the status page queries that one fast,
eventually-consistent view instead of orchestrating a live fan-out read
across four services.
`
},
{
  slug: "chat-system-design",
  title: "Case Study: Real-Time Chat System",
  tagline: "WebSockets, message ordering, delivery guarantees, and presence at scale.",
  md: `
## Requirements
**Functional:** one-to-one and group messaging, delivered in real time;
message history persisted and retrievable; online/offline presence
indicators; delivery/read receipts.
**Non-functional:** low latency for message delivery; must scale to many
concurrent open connections (fundamentally different scaling shape than a
typical stateless REST API — see below); messages must not be lost even if
the recipient is briefly offline.

## Why this can't be built on plain stateless REST/HTTP
A chat client needs the **server** to push new messages to it the moment
they arrive — a REST client polling "any new messages?" every few seconds
either wastes resources (constant polling) or adds unacceptable latency
(waiting for the next poll interval). **WebSockets** (a persistent,
full-duplex TCP connection, upgraded from an initial HTTP handshake) is the
standard fit — the server can push a message down an already-open
connection the instant it arrives.

## The scaling wrinkle WebSockets introduce: stateful connections
Unlike a stateless REST API request (which any instance behind a load
balancer can handle, since it carries all context it needs), a WebSocket
connection is **stateful and long-lived** — it's pinned to one specific
server instance for its entire duration. This changes the architecture in
a way that's easy to underestimate in a first pass at the design:

\`\`\`
[Client A] ══ persistent WS connection ══ [Chat Server 1]
[Client B] ══ persistent WS connection ══ [Chat Server 2]

Client A sends a message to Client B.
Chat Server 1 has no direct connection to Client B — it needs to
find out that B is connected to Server 2, and route the message there.
\`\`\`

## Routing across server instances: a connection registry + pub/sub
A shared registry (commonly Redis) maps \`userId → serverInstanceId\` for
every currently-connected user. When Server 1 needs to deliver a message to
a user connected elsewhere, it looks up which instance owns that
connection and publishes the message on a pub/sub channel (Redis Pub/Sub,
or a Kafka topic partitioned appropriately) that every server instance
subscribes to — the owning instance picks it up and pushes it down its
local WebSocket connection to the recipient.

\`\`\`
[Chat Server 1] → publish(message, targetUser=B) → [Redis Pub/Sub]
                                                            │
                                          every server instance subscribes
                                                            │
[Chat Server 2] ← receives it, sees it owns B's connection ← 
              → pushes down B's WebSocket connection
\`\`\`

## Message persistence and ordering
Every message is also written to a durable store (often a wide-column store
like Cassandra, partitioned by conversation ID, since chat access patterns
are almost always "give me the last N messages for this conversation" —
a natural fit for that kind of partition key) — the WebSocket push is for
real-time delivery to an *online* recipient; the persisted copy is what a
client fetches on reconnect/app-open to catch up on history, and what
guarantees delivery to an offline recipient once they reconnect.

Within one conversation, message ordering matters — using the conversation
ID as a partition/shard key (the same principle as Kafka's per-key
ordering, see the Kafka core-concepts note) keeps all of one conversation's
messages ordered relative to each other, without needing a global order
across the entire system.

## Presence
"Online/offline" status is itself a small, extremely write-heavy,
eventually-consistent problem — typically implemented as a TTL'd key per
user in a fast key-value store (heartbeat refreshes the TTL periodically;
expiry means "presumed offline"), broadcast to relevant customers via the
same pub/sub mechanism used for message delivery, rather than a
strongly-consistent database write on every connect/disconnect.

## Delivery and read receipts
Modeled as their own small event stream per message (sent → delivered →
read), each transition published the same way as a chat message itself —
conceptually just another kind of event flowing through the same
routing/pub-sub infrastructure, rather than a fundamentally different
subsystem.
`
},
];
