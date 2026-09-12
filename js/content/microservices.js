window.CONTENT = window.CONTENT || {};
window.CONTENT.microservices = [
{
  slug: "api-gateway",
  title: "API Gateway",
  tagline: "One front door for many services — routing, auth, and cross-cutting concerns in one place.",
  md: `
## The problem
A UI or external client shouldn't need to know about, or call, ten different
microservices directly — that couples the client to your internal topology,
duplicates auth logic in every service, and makes CORS a nightmare. An **API
Gateway** sits in front of the whole system as a single entry point.

## What it typically handles
- **Routing** — \`/api/subscriptions/**\` → subscription-service, \`/api/customers/**\`
  → customer-service.
- **Authentication** — validate the JWT once, at the edge, rather than in
  every downstream service (though defense-in-depth argues for validating
  again downstream too — see Zero Trust below).
- **Rate limiting & throttling** — protect backend services from being
  overwhelmed by a single noisy client.
- **Request/response transformation** — adapt a legacy client's request shape
  without changing the backend service.
- **Aggregation** — for simple cases, combine responses from 2–3 services
  into one payload (though heavy aggregation belongs in a dedicated BFF —
  see that pattern).

## Common implementations
- **Spring Cloud Gateway** — reactive, built on WebFlux, the standard choice
  in a Spring ecosystem.
- **Netflix Zuul** — the older, blocking-model predecessor; largely
  superseded by Spring Cloud Gateway.
- **Kong / NGINX / Envoy** — infrastructure-layer gateways, language-agnostic.
- Cloud-managed: AWS API Gateway, Azure API Management.

\`\`\`yaml
# Spring Cloud Gateway route config
spring:
  cloud:
    gateway:
      routes:
        - id: subscription-service
          uri: lb://subscription-service        # lb:// = resolve via service discovery
          predicates:
            - Path=/api/v1/subscriptions/**
          filters:
            - StripPrefix=1
            - name: CircuitBreaker
              args:
                name: subscriptionCB
                fallbackUri: forward:/fallback/subscriptions
\`\`\`

## The trade-off: a new single point of failure
The gateway itself must now be highly available and low-latency, since
**every** request flows through it — treat it with the same operational
seriousness as your most critical backend service, and keep its own logic
thin (routing/auth/rate-limiting), not business logic.

## Gateway vs. Service Mesh
A gateway handles **north-south** traffic (external client → cluster). A
service mesh (see that pattern) handles **east-west** traffic (service →
service, inside the cluster). Large systems often use both, for different
concerns.
`
},
{
  slug: "service-discovery",
  title: "Service Discovery",
  tagline: "How a caller finds a live instance of a service whose location keeps changing.",
  md: `
## The problem
In a containerized/auto-scaled environment, service instances come and go —
IPs change on every deploy, scale-out event, or pod restart. Hard-coding
\`http://subscription-service-host:8080\` breaks the moment that instance
disappears.

## Client-side vs. server-side discovery
- **Client-side discovery** — the calling service asks a registry ("who's
  running \`subscription-service\` right now?") and picks an instance itself
  (often with client-side load balancing). Netflix Eureka + Spring Cloud
  LoadBalancer is the classic Spring example.
- **Server-side discovery** — the caller just calls a stable name/URL, and a
  load balancer or gateway in front of it resolves and routes to a live
  instance. This is how **Kubernetes Services** work: you call
  \`http://subscription-service\`, and \`kube-proxy\`/CoreDNS handle resolving
  that to a healthy pod IP — the application code doesn't participate in
  discovery at all.

## Spring Cloud + Eureka example (client-side)
\`\`\`java
@SpringBootApplication
@EnableDiscoveryClient
public class SubscriptionServiceApplication { ... }
\`\`\`
\`\`\`yaml
eureka:
  client:
    service-url:
      defaultZone: http://eureka-server:8761/eureka/
  instance:
    lease-renewal-interval-in-seconds: 10   # heartbeat — misses mean the instance is deregistered
\`\`\`
\`\`\`java
@Service
public class CustomerClient {
    private final RestClient restClient;  // configured with a load-balanced interceptor

    public Customer getCustomer(String id) {
        // "customer-service" is resolved to a real host:port by the load balancer,
        // using the current list of healthy instances from Eureka
        return restClient.get().uri("http://customer-service/api/v1/customers/{id}", id)
                .retrieve().body(Customer.class);
    }
}
\`\`\`

## Why Kubernetes shifted the industry away from Eureka
On Kubernetes, service discovery is a **platform-level** concern (built-in
DNS + \`Service\` objects + health-checked endpoints) — running Eureka
*inside* Kubernetes duplicates functionality the platform already gives you
for free. Most new Spring Boot microservices deployed on Kubernetes today
skip Eureka entirely and rely on Kubernetes-native discovery + Spring Cloud
Gateway or a service mesh for routing.

## Health checks are what make discovery trustworthy
Discovery is only as good as the health signal behind it — this is exactly
why Actuator's \`/actuator/health/readiness\` matters: an instance that's
"discoverable" but not actually ready to serve traffic will send real
requests to fail.
`
},
{
  slug: "circuit-breaker",
  title: "Circuit Breaker",
  tagline: "Stop calling a failing dependency before it takes you down too.",
  md: `
## The problem
If service A calls service B synchronously and B becomes slow or
unresponsive, A's threads start piling up waiting on B — under load, A can
exhaust its own thread pool and become unavailable too, even though A itself
is healthy. A single failing downstream dependency cascades into a
system-wide outage. This is exactly the kind of scenario Netflix's Hystrix
(the pattern's original popularizer, now succeeded by Resilience4j) was
built to prevent.

## The three states
\`\`\`
CLOSED (normal) --[failure rate exceeds threshold]--> OPEN (fail fast, no real calls made)
OPEN --[wait duration elapses]--> HALF_OPEN (allow a few trial calls through)
HALF_OPEN --[trial calls succeed]--> CLOSED
HALF_OPEN --[trial calls fail]--> OPEN (reset the wait timer)
\`\`\`
While **OPEN**, calls to the failing dependency fail immediately (or hit a
fallback) without even attempting the network call — this is the key
protective mechanism: it stops piling on pressure to a system that's already
struggling, and frees the caller's own resources instead of tying them up in
timeouts.

## Configuration (Resilience4j / Spring Boot)
\`\`\`yaml
resilience4j:
  circuitbreaker:
    instances:
      sfdc:
        sliding-window-type: COUNT_BASED
        sliding-window-size: 20
        minimum-number-of-calls: 10       # don't trip on the first few calls
        failure-rate-threshold: 50        # % failures in the window that opens the circuit
        wait-duration-in-open-state: 30s
        permitted-number-of-calls-in-half-open-state: 5
        slow-call-duration-threshold: 2s  # slow calls also count toward "failure"
        slow-call-rate-threshold: 80
\`\`\`
See the Spring Boot resilience-patterns note for the full \`@CircuitBreaker\`
annotation usage and fallback method wiring.

## Always pair it with a fallback
An open circuit that just throws an exception up the stack is only half the
pattern — decide, per call site, what "graceful degradation" means: a
cached/stale value, a default/empty response, or a queued retry for later.
For a "look up customer in SFDC" call, a sensible fallback might be
"proceed as if no match was found, and flag the record for manual review" —
exactly the kind of skipped-but-recorded behavior a real subscription/customer
onboarding flow needs.

## Circuit Breaker vs. Retry vs. Timeout
These solve different, complementary problems: **Timeout** bounds how long
you wait for one call. **Retry** re-attempts a failed call (a few times).
**Circuit Breaker** stops attempting entirely once failures are persistent,
rather than retrying into a dependency that's clearly down. Use all three
together — a timeout on each attempt, a small number of retries with
backoff, wrapped in a circuit breaker that trips if the retries keep failing.
`
},
{
  slug: "saga-pattern",
  title: "Saga Pattern (Choreography & Orchestration)",
  tagline: "Managing a transaction that spans multiple services, without distributed 2PC.",
  md: `
## The problem
A single database transaction can't span multiple microservices — each owns
its own database (see Database per Service). But many real business
operations (create a customer → create subscriptions → reserve seats → send
notification) touch several services and need to succeed or fail *together*.
Two-phase commit (2PC) across services is generally avoided in microservice
architectures — it requires all participants to be available and locks
resources for the duration, which is exactly the kind of tight coupling
microservices are meant to avoid.

A **saga** instead breaks the operation into a sequence of local
transactions, each in one service, with a defined **compensating
transaction** for each step to undo it if a later step fails.

## Choreography — services react to each other's events
\`\`\`
CustomerService: creates customer → publishes CustomerCreated
SubscriptionService: listens for CustomerCreated → creates subscription → publishes SubscriptionCreated
ActivationService: listens for SubscriptionCreated → reserves seat → publishes SeatReserved
  (if seat reservation fails) → publishes SeatReservationFailed
SubscriptionService: listens for SeatReservationFailed → compensates by cancelling the subscription
CustomerService: listens for SubscriptionCancelled → compensates if needed
\`\`\`
No central coordinator — each service knows only "what event do I react to,
and what event do I emit next." Simple for a small number of steps, but the
overall flow becomes hard to see from any single place as the chain grows,
and debugging "why did step 4 never happen" means tracing events across
every service's logs.

## Orchestration — a central coordinator drives the sequence
\`\`\`java
@Component
public class CustomerOnboardingSaga {

    public void execute(CustomerRequest req) {
        SagaTransaction tx = sagaLog.begin(req);
        try {
            CustomerResult customer = customerService.create(req);
            tx.recordStep("CUSTOMER_CREATED", customer);

            SubscriptionResult subscription = subscriptionService.create(req, customer);
            tx.recordStep("SUBSCRIPTION_CREATED", subscription);

            activationService.reserveSeat(subscription);
            tx.recordStep("SEAT_RESERVED");

            tx.complete();
        } catch (SagaStepException e) {
            compensate(tx);   // walk recorded steps in reverse, calling each one's undo action
        }
    }
}
\`\`\`
This is the shape of an **orchestration service that receives data from a
source system and processes create/update operations based on a
compensating saga pipeline** — a genuinely common enterprise integration
pattern, not just a textbook example. Orchestration makes the overall
process visible in one place (easier to reason about, easier to add
monitoring/alerting on stuck sagas) at the cost of the orchestrator becoming
a piece of shared infrastructure every participating service depends on.

## Compensating transactions aren't just "undo"
A compensating transaction is a **new**, forward-moving transaction that
semantically reverses a prior one — it's not a database rollback (the
original transaction already committed). "Cancel subscription" is a
compensation for "create subscription," not a literal delete in every case —
sometimes the correct compensation is marking the record cancelled/void
rather than removing it, for audit purposes.

## Choreography vs. Orchestration
| | Choreography | Orchestration |
|---|---|---|
| Coordination | Distributed, via events | Centralized, via an orchestrator |
| Coupling | Services coupled to event *contracts* | Services coupled to orchestrator's *calls* |
| Visibility | Hard to see the whole flow | Whole flow visible in one place |
| Good for | Few steps, simple reactions | Many steps, complex conditional branching, need for a saga *history* |
`
},
{
  slug: "cqrs",
  title: "CQRS (Command Query Responsibility Segregation)",
  tagline: "Separate models for writing data and reading it.",
  md: `
## The problem
A single model (one set of entities, one schema) used for both writes and
reads works fine at small scale, but starts to strain as requirements
diverge: writes need strict validation and normalization; reads often need
denormalized, aggregated, differently-indexed views (a dashboard querying
"subscriptions per customer per region" doesn't want to join five normalized
tables on every request). Optimizing one schema for both purposes is
inherently a compromise.

**CQRS** splits the model in two: a **command** side that handles writes
(validated, normalized, the source of truth) and a **query** side optimized
purely for reads (denormalized, possibly a different database entirely).

## A simple, same-database version
Even without separate databases, CQRS at the code level means separate
read and write models:
\`\`\`java
// Command side — validated, enforces invariants
@Service
public class SubscriptionCommandService {
    public void createSubscription(CreateSubscriptionCommand cmd) {
        validate(cmd);
        Subscription entity = new Subscription(cmd);
        repository.save(entity);
        eventPublisher.publish(new SubscriptionCreatedEvent(entity));
    }
}

// Query side — a separate, denormalized read model, no business logic
@Service
public class SubscriptionQueryService {
    public SubscriptionSummaryView getSummary(String customerId) {
        return summaryViewRepository.findByCustomerId(customerId); // pre-joined, pre-aggregated
    }
}
\`\`\`

## Full CQRS — separate databases, kept in sync via events
\`\`\`
Write path:  API → Command Service → Write DB (PostgreSQL, normalized)
                                         │
                                         ▼ publishes domain events (Kafka)
Read path:   API → Query Service → Read DB (Elasticsearch/MongoDB, denormalized, indexed for search)
\`\`\`
The query-side database is rebuilt/updated asynchronously from the events the
write side emits — which means the read model is **eventually consistent**,
not immediately consistent, with the write model. That's the core trade-off:
you accept a small propagation delay in exchange for read performance and
flexibility that a single normalized schema can't give you.

## When it's worth the complexity
- Read and write workloads have very different scale characteristics (a
  reporting/search feature vastly more read-heavy than the transactional
  write path).
- The read side needs a fundamentally different data shape or storage
  technology (full-text search, graph queries, heavy aggregation) than the
  write side.
- **Skip it** for a typical CRUD service — full CQRS with separate stores is
  real operational complexity (two databases to run, a sync pipeline to
  monitor, eventual-consistency bugs to reason about), and most services
  never need more than the "separate read/write model classes, same
  database" version above.

## CQRS often pairs with Event Sourcing, but doesn't require it
You can rebuild the read model from domain events (Event Sourcing) or simply
from CDC (change-data-capture) on the write database, or from explicit
"publish an event on every write" code as shown above — CQRS is about the
model split, Event Sourcing is a separate decision about how the write side
stores its history.
`
},
{
  slug: "event-sourcing",
  title: "Event Sourcing",
  tagline: "Store the sequence of events that happened, not just the current state.",
  md: `
## The core idea
Instead of persisting an entity's **current state** (a row that gets
UPDATEd in place, losing history) an event-sourced system persists every
**state-changing event** that ever happened to it, in an append-only log.
Current state is derived by replaying events, not stored directly (though
in practice it's usually also cached/snapshotted for read performance).

\`\`\`
Traditional:  subscription table row: { id: 1, status: "ACTIVE", seatCount: 5 }
              (previous states overwritten, no history without a separate audit table)

Event-sourced: SubscriptionCreated{id:1, seatCount:3}
               SeatCountIncreased{id:1, delta:2}
               SubscriptionActivated{id:1}
               → current state derived by folding all three events in order
\`\`\`

## Implementation sketch
\`\`\`java
public class Subscription {
    private String id;
    private SubscriptionStatus status;
    private int seatCount;

    // rebuild state by replaying history — this is the entire "read" mechanism
    public static Subscription replay(List<DomainEvent> events) {
        Subscription e = new Subscription();
        events.forEach(e::apply);
        return e;
    }

    private void apply(DomainEvent event) {
        switch (event) {
            case SubscriptionCreated c -> { this.id = c.id(); this.seatCount = c.seatCount(); }
            case SeatCountIncreased s -> this.seatCount += s.delta();
            case SubscriptionActivated a -> this.status = SubscriptionStatus.ACTIVE;
            default -> throw new IllegalStateException("Unknown event " + event);
        }
    }
}
\`\`\`
Each command handler validates against the *replayed* current state, then
appends a new event — it never issues an UPDATE.

## What you get for free
- **A complete, tamper-evident audit trail** — genuinely valuable for
  domains with compliance/audit requirements (financial transactions,
  subscription/licensing history, anything a regulator might ask "prove this
  was the state on this date" about).
- **Temporal queries** — "what did this entity look like as of last Tuesday"
  is just "replay events up to that timestamp," not a feature you have to
  build separately.
- Natural fit with CQRS — the event log **is** the write model; one or more
  read models are projections built by consuming the same events.

## The real costs
- **Replaying a long event history is slow** — mitigated with periodic
  snapshots (store the folded state every N events, replay only events after
  the last snapshot), but that's more machinery to build and keep correct.
- **Event schema evolution is hard** — you can never delete or meaningfully
  "fix" a past event; a bug in how an old event type is interpreted has to be
  handled with versioned event schemas and upcasting logic, forever.
- Queries that need "current state across many entities" (a dashboard) are
  awkward against a raw event log — you'll want CQRS-style projections
  anyway, which is real additional infrastructure.

## When it's worth it
Domains where the *history itself* is a first-class business requirement
(audit, compliance, "show me exactly what happened and when") justify the
cost. For a typical service where only current state matters and an
occasional audit table/CDC log would satisfy compliance needs, plain CRUD
with a separate audit log is usually the pragmatic choice.
`
},
{
  slug: "strangler-fig",
  title: "Strangler Fig Pattern",
  tagline: "Migrate off a legacy system incrementally, without a risky big-bang rewrite.",
  md: `
## The problem
Rewriting a large legacy system in one shot is high-risk: it takes months or
years with no incremental value delivered, requires freezing the legacy
system's functionality mid-migration (which the business rarely tolerates),
and a big-bang cutover means every migrated piece is untested in production
until the very end.

## The pattern
Named after strangler fig vines, which grow around a host tree and gradually
replace it — you build the new system incrementally **around** the legacy
one, routing an increasing share of traffic to new functionality as it's
built, until the legacy system can finally be decommissioned.

\`\`\`
Phase 1:  [Client] → [Facade/Gateway] → [Legacy Monolith]  (100% legacy)

Phase 2:  [Client] → [Facade/Gateway] → routes /subscriptions/** → [New Subscription Service]
                                       → routes everything else → [Legacy Monolith]

Phase 3:  [Client] → [Facade/Gateway] → routes most paths → [New Microservices]
                                       → routes remaining paths → [Legacy Monolith]

Phase 4:  [Client] → [Facade/Gateway] → [New Microservices]  (legacy fully decommissioned)
\`\`\`
The **facade/gateway layer** is what makes this safe — it's the single
routing point that decides, per-request, whether legacy or new code handles
it, and that decision can change incrementally (even per-endpoint, even
per-percentage-of-traffic for a canary-style rollout) without the client
ever knowing.

## What this looks like in practice
This is exactly the shape of "study the client's existing legacy system,
then design a microservice architecture" migration work: the legacy JAX-RS
system keeps running and serving traffic for functionality not yet migrated,
while new Spring Boot microservices are stood up one bounded-context at a
time (an Subscription service, a Customer/Activation service, and so on),
each cut over independently once it's proven correct against real traffic.

## Data migration is the hard part, not routing
Routing decisions are the easy 20% — the hard 80% is usually: does the new
service own its own database from day one (requiring a data sync/migration
strategy, potentially via CDC from the legacy DB), or does it read from the
legacy database temporarily during transition? Getting this wrong is the
most common way strangler-fig migrations stall out half-finished.

## Why teams choose it over a rewrite
- Continuous delivery of value — each strangled piece ships and starts
  paying off immediately, rather than waiting for a full rewrite.
- Risk is bounded to one bounded-context at a time — a bad migration of the
  Subscription service doesn't put Customer or Activation at risk.
- The legacy system keeps working as a safety net throughout — you can
  always route traffic back to it if a newly-migrated piece has issues.
`
},
{
  slug: "sidecar-pattern",
  title: "Sidecar Pattern",
  tagline: "Attach cross-cutting infrastructure to a service without touching its code.",
  md: `
## The problem
Cross-cutting infrastructure concerns — mTLS between services, retries,
circuit breaking, metrics collection, log shipping — could be implemented as
a library linked into every service. But that means every team, in every
language, has to adopt and keep that library updated in lockstep, and a
library upgrade means redeploying every single service.

## The pattern
Deploy a second container **alongside** the main application container, in
the same pod/host, sharing the same network namespace and lifecycle. The
sidecar handles the cross-cutting concern; the main application container
stays focused purely on business logic and doesn't even need to know the
sidecar exists.

\`\`\`
┌─────────────────── Pod ───────────────────┐
│  ┌──────────────────┐  ┌────────────────┐ │
│  │  subscription-svc  │  │  envoy sidecar │ │
│  │  (business logic) │◄─┤  (mTLS, retry, │ │
│  │  :8080            │  │   metrics,     │ │
│  │                    │  │   tracing)     │ │
│  └──────────────────┘  └────────────────┘ │
│         shared network namespace           │
└─────────────────────────────────────────────┘
\`\`\`
All outbound/inbound traffic for the service is transparently routed through
the sidecar proxy (usually via \`iptables\` rules injected at pod startup),
which applies mTLS, collects metrics, enforces retries/timeouts, and reports
distributed tracing spans — without a single line of code changed in
\`subscription-svc\` itself.

## This is the foundation of a service mesh
**Istio**, **Linkerd**, and similar service mesh technologies are, at their
core, a fleet of sidecar proxies (Istio uses Envoy) plus a control plane that
configures them all centrally. "Adopting a service mesh" mostly means
"injecting a sidecar into every pod" plus a control plane to manage routing
rules, mTLS certificates, and traffic policies across the whole mesh, not
per-service.

## Other sidecar use cases beyond service mesh
- **Log/metric shipping** — a Fluentd or Filebeat sidecar tails the main
  container's log files and ships them to a central aggregator, so the
  application doesn't need a logging-shipping library at all.
- **Config/secret sync** — a sidecar that watches a secrets manager and
  writes updated secrets to a shared volume the main container reads from.
- **Local caching/queueing proxy** — a sidecar that batches or buffers
  outbound calls to a downstream service.

## The trade-off
Every pod now runs (at minimum) two containers — more resource overhead per
instance, and a genuinely new operational thing to monitor and debug
(sidecar crash-looping, sidecar/app version skew). Worth it once you have
enough services that a shared cross-cutting concern justifies centralizing —
overkill for a small handful of services, where a shared library is simpler.
`
},
{
  slug: "backend-for-frontend",
  title: "Backend for Frontend (BFF)",
  tagline: "One tailored backend per client type, instead of one generic API serving all of them badly.",
  md: `
## The problem
A single, generic backend API trying to serve a web app, a mobile app, and a
partner integration all at once tends to satisfy none of them well: mobile
clients want small, aggregated payloads (bandwidth/battery matter); a web
dashboard might want a large, denormalized payload optimized for one
screen; a partner API needs a stable, versioned contract that can't churn
with every internal UI change. Compromising to serve all three from one API
either bloats every response for everyone, or forces a proliferation of
query parameters and conditional fields.

## The pattern
Build a **thin backend layer per client experience**, each calling the
underlying microservices and shaping the response specifically for its
client:
\`\`\`
[Mobile App]  → [Mobile BFF]  ─┐
[Web App]     → [Web BFF]     ─┼─► [Subscription Service] [Customer Service] [Activation Service]
[Partner API] → [Partner BFF] ─┘
\`\`\`
Each BFF is owned (ideally) by the team that owns the corresponding client,
not by a central "backend team" — so the mobile team can add/change fields
in the Mobile BFF response without coordinating with the web team, and
without touching the underlying microservices at all.

## Example: the same underlying data, shaped two ways
\`\`\`java
// Mobile BFF — small payload, only what the mobile UI needs
@GetMapping("/mobile/subscriptions/{customerId}")
public MobileSubscriptionSummary getMobileSummary(@PathVariable String customerId) {
    var subscriptions = subscriptionClient.getByCustomer(customerId);
    return new MobileSubscriptionSummary(subscriptions.size(), subscriptions.get(0).status());
}

// Web BFF — full aggregation across three services, for a dashboard view
@GetMapping("/web/subscriptions/{customerId}/dashboard")
public SubscriptionDashboardView getDashboard(@PathVariable String customerId) {
    var subscriptions = subscriptionClient.getByCustomer(customerId);
    var customer = customerClient.get(customerId);
    var seats = activationClient.getSeats(customerId);
    return SubscriptionDashboardView.aggregate(subscriptions, customer, seats); // heavier composition than the API gateway should own
}
\`\`\`

## BFF vs. API Gateway
They can look similar, but the intent differs: an API Gateway is typically
**one** shared entry point handling generic cross-cutting concerns (auth,
rate limiting, routing) for *all* clients. A BFF is explicitly **per-client**
and owns response *shaping*/aggregation logic specific to that client's
needs — heavy aggregation belongs in a BFF, not bloating a shared gateway
that every client type has to route through.

## When it's worth the extra services
Worth it once client types have genuinely divergent needs and enough scale
that a dedicated team owns each client experience end-to-end. For a system
with one client type (just a web app, say), a single well-designed API is
simpler and BFF is unnecessary layering.
`
},
{
  slug: "database-per-service",
  title: "Database per Service",
  tagline: "The data-ownership rule that makes independent deployability actually possible.",
  md: `
## The rule
Each microservice owns its own database (or schema, at minimum, with hard
access boundaries) and is the **only** service allowed to access it
directly. Other services that need that data go through the owning
service's API — never a direct database connection, view, or shared schema.

\`\`\`
BAD:                              GOOD:
[Customer Svc] ─┐                  [Customer Svc]     [Subscription Svc]
[Subscription   ├──► [Shared DB]        │                    │
 Svc]         ─┘                       ▼                    ▼
                                  [Customer DB]      [Subscription DB]
                                       ▲
                                       │ (API call, not direct query)
                            Subscription Svc calls Customer Svc's REST/GraphQL API
                            when it needs customer data
\`\`\`

## Why this rule matters more than it seems to
A shared database is the single most common way microservices architectures
quietly turn back into a distributed monolith: if two services both read and
write the same tables, they're coupled at the schema level even though
they're deployed separately — one team can't change a column without
coordinating with every other team touching that table, which defeats the
entire point of splitting into services. Independent deployability is the
actual payoff of microservices, and a shared database silently removes it.

## The consequence: no cross-service JOINs
This is the trade-off that surprises teams new to microservices the most —
you genuinely lose the ability to write a SQL JOIN across two services' data.
Instead:
- Call the other service's API and join in application code (fine for
  low-volume, request-time lookups).
- Maintain a local, denormalized **read replica** of the data you need,
  kept in sync via events (this is exactly what CQRS's read-model
  projections are for).
- Accept eventual consistency for anything that would have been a
  cross-service JOIN — you can't have both service independence and
  real-time cross-service consistency for free.

## Polyglot persistence — a bonus, not just a constraint
Once each service owns its data fully, nothing forces every service onto the
same database technology. An subscription service with relational,
strongly-consistent data fits Oracle/PostgreSQL well; a search-heavy
catalog service might genuinely be better served by Elasticsearch; a
session-cache service by Redis. Database-per-service is what makes this
choice *safe* — no other service's queries depend on your schema, so you're
free to pick the right tool for your own service's access patterns.

## Where it gets awkward: reporting
A dedicated reporting/analytics need ("give me a report joining data across
five services") is exactly why data warehouses and CDC pipelines exist —
each service streams its changes (via Debezium/Kafka Connect, for instance)
into a central analytics store built *for* cross-service joins, so the
operational databases stay isolated while reporting gets what it needs
anyway.
`
},
{
  slug: "sharding-partitioning",
  title: "Sharding & Partitioning",
  tagline: "Splitting data across multiple databases when one instance isn't enough.",
  md: `
## The problem it solves
A single database instance has finite capacity — CPU, memory, disk I/O, and
connection limits eventually cap how much a single node can handle,
regardless of how well-tuned the queries are. **Sharding** splits data
horizontally across multiple database instances, each holding a subset of
the total data, so the system's total capacity scales roughly linearly with
the number of shards.

## Partitioning strategies
- **Range-based** — shard by a value range (customers A–M on shard 1, N–Z on
  shard 2). Simple, but prone to hotspots if data isn't evenly distributed.
- **Hash-based** — hash the shard key (e.g., \`customerId\`) and mod by shard
  count. Distributes evenly, but makes range queries ("all customers created
  this month") expensive, since matching rows are scattered across every
  shard.
- **Directory-based** — a lookup service maps each key to its shard
  explicitly. Most flexible (rebalancing = updating the directory), but the
  directory itself becomes a critical, must-be-fast dependency.

## Choosing a shard key
This is the single most consequential decision in a sharding design — get
it wrong and you either create hotspots (one shard vastly busier than
others) or force most queries to fan out across every shard (defeating the
purpose). A good shard key is one that most of your query patterns can
filter by *before* needing to touch other shards — \`tenantId\` for a
multi-tenant SaaS system, \`customerId\`/\`accountId\` for a system where most
access patterns are scoped to one customer.

\`\`\`java
public class ShardRouter {
    private final int shardCount;

    public DataSource resolveShardFor(String customerId) {
        int shardIndex = Math.abs(customerId.hashCode()) % shardCount;
        return shardDataSources.get(shardIndex);
    }
}
\`\`\`

## Sharding vs. Database per Service — different axes
Database per Service splits data by **service/bounded-context**
(subscription data vs. customer data live in different databases). Sharding
splits data **within** one logical dataset by key (all subscription data,
split across N databases by \`customerId\`) because one service's data volume
alone exceeds what a single database instance can handle. A large system
typically has both: each service owns its data, and a high-volume service's
own database might itself be sharded.

## Application-level complexity you take on
- **Cross-shard queries/joins** become genuinely hard — aggregating "top 10
  subscriptions this month" across all shards means querying every shard and
  merging results in application code, unless you route through a
  purpose-built aggregation layer.
- **Resharding** (changing shard count as data grows) is a significant
  migration exercise — consistent hashing minimizes how much data needs to
  move when the shard count changes, but it's still real operational work.
- Managed sharded databases (Vitess for MySQL, Citus for PostgreSQL,
  Cosmos DB, DynamoDB's built-in partitioning) absorb a lot of this
  complexity — worth strongly preferring over hand-rolled sharding logic
  unless you have a very specific reason not to.

## When you actually need it
Only once a single, well-tuned database instance and read replicas
genuinely can't keep up — sharding is a significant complexity investment,
and premature sharding (before you have the scale to justify it) tends to
cost more in engineering effort than it saves.
`
},
{
  slug: "bulkhead-pattern",
  title: "Bulkhead Pattern",
  tagline: "Isolate resource pools so one failing dependency can't starve everything else.",
  md: `
## The problem
If every outbound call from a service shares one thread pool / connection
pool, a single slow or failing downstream dependency can exhaust that shared
resource — and take down calls to *every other, perfectly healthy*
dependency along with it. A slow SFDC integration shouldn't be able to
starve the thread pool that also serves calls to Auth0 or the database.

## The pattern, named for ship design
A ship's hull is divided into watertight compartments (bulkheads) so that
flooding in one compartment doesn't sink the whole ship. Applied to
software: give each downstream dependency (or each class of operation) its
**own**, isolated pool of resources — thread pool, connection pool, or
semaphore — so exhausting one doesn't exhaust the others.

## Thread-pool bulkhead (Resilience4j)
\`\`\`yaml
resilience4j:
  thread-pool-bulkhead:
    instances:
      sfdc:
        max-thread-pool-size: 10
        core-thread-pool-size: 5
        queue-capacity: 20
      auth0:
        max-thread-pool-size: 10
        core-thread-pool-size: 5
        queue-capacity: 20
\`\`\`
\`\`\`java
@Bulkhead(name = "sfdc", type = Bulkhead.Type.THREADPOOL)
public CompletableFuture<SfdcMatch> lookup(CustomerRequest req) { ... }
\`\`\`
Calls to SFDC now run on their own dedicated pool of 10 threads, maximum —
if SFDC becomes slow and all 10 fill up, **new SFDC calls** queue or get
rejected, but calls to Auth0 (on its own separate pool) are entirely
unaffected.

## Semaphore bulkhead — lighter weight
For synchronous, non-blocking-friendly scenarios, a semaphore-based bulkhead
limits *concurrent calls* without the overhead of a dedicated thread pool:
\`\`\`yaml
resilience4j:
  bulkhead:
    instances:
      sfdc:
        max-concurrent-calls: 15
\`\`\`

## Bulkhead at the infrastructure level, too
The same principle applies above the code level: separate connection pools
per downstream database, separate Kubernetes resource quotas/limits per
service so one runaway service can't starve others on the same node, and
even separate deployments entirely for a critical path vs. a lower-priority
batch job that happens to call the same downstream system.

## Bulkhead vs. Circuit Breaker
Complementary, not competing: Bulkhead limits **how much** of your resources
one dependency can consume at once (containing the blast radius); Circuit
Breaker decides **whether to keep calling** a dependency at all once it's
clearly failing (stopping the bleeding). Use both — a bulkhead caps the
damage while the circuit breaker is still closed and learning that the
dependency is unhealthy.
`
},
{
  slug: "rate-limiting-throttling",
  title: "Rate Limiting & Throttling",
  tagline: "Protect a service from being overwhelmed by its own callers.",
  md: `
## Why it's needed
Without limits, a single misbehaving client (a retry loop with no backoff, a
runaway batch job, or simply more legitimate traffic than provisioned
capacity) can degrade or take down a service for every other caller. Rate
limiting enforces a cap on how many requests a client (or the system as a
whole) can make in a given window, protecting overall availability at the
cost of rejecting some requests from whoever exceeds their limit.

## Common algorithms
- **Fixed window** — count requests per fixed time window (e.g., per
  minute); simple, but allows a burst of 2x the limit right at a window
  boundary (a client sending max requests at 59s and again at 61s effectively
  gets double the allowance across those two seconds).
- **Sliding window** — smooths that boundary problem out by considering a
  rolling window rather than fixed buckets.
- **Token bucket** — a bucket refills with tokens at a steady rate; each
  request consumes a token, requests are rejected when the bucket is empty.
  Naturally allows short bursts (up to the bucket's capacity) while
  enforcing a steady long-term rate — the most commonly used algorithm in
  practice (this is what Resilience4j's \`RateLimiter\` implements).
- **Leaky bucket** — requests queue and are processed at a strictly
  constant rate, smoothing bursts entirely rather than allowing them.

## Resilience4j rate limiter
\`\`\`yaml
resilience4j:
  ratelimiter:
    instances:
      publicApi:
        limit-for-period: 100      # 100 requests
        limit-refresh-period: 1s   # per second
        timeout-duration: 0        # fail immediately rather than wait for the next window
\`\`\`
\`\`\`java
@RateLimiter(name = "publicApi")
public SubscriptionResponse getPublicSubscriptionStatus(String id) { ... }
\`\`\`

## Where to enforce it
- **At the gateway/edge** — protects the whole system from external abuse,
  typically per-API-key or per-IP.
- **Per downstream client, inside a service** — protects a specific
  downstream dependency (SFDC, Auth0) from being overwhelmed by *your own*
  service's calls to it, especially important if that third party has its
  own rate limits you must respect to avoid being blocked entirely.
- **Per tenant, in a multi-tenant system** — so one noisy customer's usage
  spike doesn't degrade service for every other tenant sharing the same
  infrastructure.

## Respond correctly when limiting
Return **429 Too Many Requests**, and include a \`Retry-After\` header telling
the client when to try again — a well-behaved client can use that to back
off correctly instead of hammering the endpoint in a tight retry loop, which
would defeat the purpose of rate limiting in the first place.
`
},
{
  slug: "outbox-pattern",
  title: "Transactional Outbox Pattern",
  tagline: "Reliably publish an event exactly when — and only when — the related DB write commits.",
  md: `
## The problem it solves
A service that writes to its database *and* publishes a Kafka event as two
separate operations has a reliability gap: if the DB write succeeds but the
Kafka publish fails (network blip, broker unavailable), the event is
silently lost — other services never learn the subscription was created, and
there's no local sign anything went wrong, because the DB write itself
succeeded. Reversing the order (publish first, then write) has the mirror
problem: the event fires but the DB write can still fail.

## The pattern
Write the "event to publish" into an **outbox table**, in the **same local
database transaction** as the actual business data change — since it's one
transaction, both succeed or both roll back together, with no gap between
them. A separate process then reads the outbox table and actually publishes
to Kafka, retrying until it succeeds.

\`\`\`java
@Transactional
public void createSubscription(SubscriptionRequest req) {
    Subscription saved = subscriptionRepository.save(toEntity(req));

    // written in the SAME transaction as the entity itself
    outboxRepository.save(new OutboxEvent(
        "SubscriptionCreated",
        objectMapper.writeValueAsString(SubscriptionCreatedEvent.from(saved)),
        Instant.now()
    ));
    // if either save() call fails, BOTH roll back — no lost or orphaned event possible
}
\`\`\`

## Getting the outbox table to Kafka: two approaches
- **Polling publisher** — a scheduled job periodically queries
  \`WHERE published = false\`, publishes each row to Kafka, then marks it
  published. Simple to build, but adds polling latency and load on the
  database.
- **Change Data Capture (CDC)** — a tool like **Debezium** tails the
  database's transaction log (e.g., PostgreSQL's WAL, Oracle's redo log)
  directly and streams new outbox rows to Kafka as they're committed — no
  polling, near-real-time, and it doesn't add query load to the database at
  all. This is the preferred approach in mature event-driven systems, though
  it does add Debezium/Kafka Connect as new infrastructure to run.

## Guarantees this gives you — and doesn't
The outbox pattern guarantees **at-least-once** delivery of the event
(eventually — after a commit, the event *will* be published, possibly more
than once if the publisher crashes mid-batch and retries). It does not give
you exactly-once delivery on its own — the consuming side still needs to be
**idempotent** (see the Kafka delivery-semantics note) to handle the
occasional duplicate safely.

## Where it fits with Saga
The transactional outbox is what makes **choreographed sagas** actually
reliable in practice — a saga step's local transaction commits its data
change and its "next event" atomically via the outbox, so the rest of the
saga can trust that every committed step really did announce itself, with
no silent gaps for the saga to hang on indefinitely.
`
},
{
  slug: "config-server-pattern",
  title: "Externalized Config Server",
  tagline: "Centralize configuration across many services instead of baking it into each one.",
  md: `
## The problem
With dozens of microservices, each with its own \`application.yml\`,
propagating a shared config change (a new downstream URL, a feature flag, a
rotated credential) means redeploying every affected service individually —
slow, error-prone, and hard to audit who changed what and when.

## The pattern
A dedicated **config server** holds configuration for every service and
environment (often backed by a Git repo, so config changes are versioned,
reviewable, and revertable just like code), and each service fetches its
config from the server at startup — and optionally refreshes it at runtime
without a restart.

\`\`\`
config-repo (Git)
  ├── subscription-service.yml
  ├── subscription-service-prod.yml
  ├── customer-service.yml
  └── application.yml         # shared defaults across all services

           ▲ reads from
    ┌──────┴───────┐
    │ Config Server │
    └──────┬───────┘
           │ services fetch their config at startup
   ┌───────┼────────┬─────────────┐
   ▼       ▼         ▼             ▼
subscription  customer  activation  notification
 -service    -service  -service     -service
\`\`\`

## Spring Cloud Config
\`\`\`yaml
# subscription-service's bootstrap config
spring:
  config:
    import: "configserver:http://config-server:8888"
  application:
    name: subscription-service
  cloud:
    config:
      fail-fast: true       # refuse to start if config can't be fetched — better than starting misconfigured
\`\`\`
The service requests config by its \`spring.application.name\` and active
profile, and the config server resolves \`subscription-service-prod.yml\`
(profile-specific) layered over \`subscription-service.yml\` (service defaults)
layered over \`application.yml\` (global defaults) — the same precedence
concept as local Spring profiles, just centralized.

## Runtime refresh without a restart
\`\`\`java
@RefreshScope   // beans in this scope get re-created when config changes, no restart needed
@ConfigurationProperties(prefix = "sfdc")
public class SfdcProperties { ... }
\`\`\`
Combined with a \`/actuator/refresh\` endpoint (or, at larger scale, a
message-bus-driven \`spring-cloud-bus\` broadcast to refresh **every**
instance of **every** service at once), a config change in Git can
propagate to running services without redeployment.

## Alternatives, and when they fit better
- **Kubernetes ConfigMaps/Secrets** — the platform-native equivalent; many
  teams on Kubernetes skip a dedicated Spring Cloud Config server entirely
  and mount ConfigMaps as environment variables or files instead, the same
  way service discovery shifted to Kubernetes-native mechanisms.
- **HashiCorp Vault / cloud secrets managers** — purpose-built specifically
  for *secrets* (credentials, API keys) with encryption, rotation, and
  fine-grained access policies — generally a better fit than a config server
  for anything sensitive, even if you use a config server for non-secret
  settings.
`
},
{
  slug: "health-check-api",
  title: "Health Check API Pattern",
  tagline: "The contract that lets orchestrators and load balancers make correct decisions about a service.",
  md: `
## Why this needs to be a deliberate design, not an afterthought
Every piece of infrastructure that manages a service's lifecycle — a
Kubernetes kubelet deciding whether to restart a pod, a load balancer
deciding whether to route traffic to an instance, a deployment tool deciding
whether a rollout succeeded — needs a reliable, fast, honest answer to "is
this instance healthy right now?" A health check endpoint that always
returns 200 (or that's expensive/slow to compute) actively misleads every
one of those systems.

## Liveness vs. readiness — not the same question
- **Liveness** — is the process itself broken (deadlocked, in an
  unrecoverable state)? A liveness failure should trigger a **restart**.
  Keep this check minimal — checking the JVM can respond at all — because a
  liveness check that depends on a downstream dependency will cause
  Kubernetes to restart a perfectly healthy pod just because, say, SFDC is
  down, which doesn't fix anything and adds restart churn on top of an
  already-degraded situation.
- **Readiness** — is the instance ready to accept traffic *right now*? A
  readiness failure should **remove the instance from the load balancer**,
  not restart it — an instance that's still warming its cache, or that's
  lost connectivity to a critical downstream, should stop receiving new
  traffic without being killed (it might recover on its own once the
  downstream comes back).

## Spring Boot Actuator's health groups
\`\`\`yaml
management:
  endpoint:
    health:
      probes:
        enabled: true
      group:
        liveness:
          include: livenessState        # minimal — process-level only
        readiness:
          include: readinessState, sfdcHealthIndicator, db  # can include real dependency checks
\`\`\`
\`\`\`yaml
# Kubernetes pod spec
livenessProbe:
  httpGet: { path: /actuator/health/liveness, port: 8080 }
  periodSeconds: 10
readinessProbe:
  httpGet: { path: /actuator/health/readiness, port: 8080 }
  periodSeconds: 5
\`\`\`

## Deep vs. shallow health checks
A **shallow** check ("is the HTTP server responding") tells you the process
is alive but nothing about whether it can actually do its job. A **deep**
check verifies the dependencies the service actually needs (database
connectivity, a critical downstream API) — but deep checks belong in
**readiness**, never liveness, for the reason above, and should have their
own short timeout so one slow dependency check doesn't make the whole health
endpoint hang.

## A health check API is also a discovery/gateway dependency
Recall from the Service Discovery note: discovery is only as trustworthy as
the health signal behind it. A well-designed health check endpoint isn't
just an operational nicety — it's a load-bearing part of how routing,
scaling, and deployment decisions get made correctly across the whole
system.
`
},
{
  slug: "distributed-tracing",
  title: "Distributed Tracing",
  tagline: "Follow one request across every service it touches.",
  md: `
## The problem
A single user-facing request in a microservice architecture might touch six
services, three databases, and a Kafka topic before a response comes back.
When something's slow or fails, grepping through six separate services'
logs — each with their own timestamps and no shared identifier — to
reconstruct what happened is genuinely painful, and gets worse as the
number of services grows.

## Trace, span, and context propagation
- A **trace** represents one end-to-end request, identified by a single
  **trace ID** generated at the very first entry point (typically the
  gateway).
- A **span** represents one unit of work within that trace — one service
  call, one database query — each with its own span ID and a reference to
  its parent span, forming a tree that shows the full call graph.
- **Context propagation** is how the trace ID and current span ID travel
  along with the request — as HTTP headers between services
  (\`traceparent\` in the W3C Trace Context standard), and as Kafka message
  headers across asynchronous boundaries.

\`\`\`
Trace abc123
├── span: API Gateway              (12ms)
│   └── span: SubscriptionService.create   (340ms)  ← the slow one
│       ├── span: SfdcClient.lookup             (280ms)  ← found it
│       ├── span: SubscriptionRepository.save    (15ms)
│       └── span: KafkaTemplate.send             (8ms)
\`\`\`
That view — impossible to reconstruct from separate logs without a shared
trace ID — immediately shows the SFDC call as the bottleneck.

## Spring Boot + Micrometer Tracing
\`\`\`xml
<dependency>
  <groupId>io.micrometer</groupId>
  <artifactId>micrometer-tracing-bridge-otel</artifactId>
</dependency>
\`\`\`
With this on the classpath, Spring Boot automatically instruments incoming
HTTP requests, outbound \`RestClient\`/\`WebClient\` calls, and (with the Kafka
bridge) message headers — trace IDs propagate across service boundaries
without manual instrumentation in most cases. Logs get automatically
enriched with the current trace/span ID too, so even raw log aggregation
becomes filterable by trace.

## The backend: where traces actually get collected and viewed
Instrumentation emits spans; something needs to collect, store, and
visualize them — **Jaeger**, **Zipkin**, and **Grafana Tempo** are common
open-source choices, alongside vendor platforms (Dynatrace, Datadog) that
bundle tracing with logging and metrics into one pane of glass.

## Sampling — you (almost) never trace 100% of requests
At real production volume, storing a full trace for every single request is
expensive and often unnecessary. **Sampling** (e.g., trace 10% of requests,
or always trace requests that error/exceed a latency threshold — "tail-based
sampling") keeps overhead manageable while still capturing enough signal to
diagnose issues, especially if you bias sampling toward the interesting
(slow, failed) requests rather than sampling uniformly at random.
`
},
];
