# Java Backend Field Notes

A daily-reading reference site for Java backend engineering — built as a
static site (HTML/CSS/JS, no build step) so it can be hosted directly on
GitHub Pages.

**Live structure:** sidebar navigation grouped by topic, full-text search,
syntax-highlighted code, a "mark as read" tracker (stored in your browser),
and previous/next paging through each section — designed to be read in
small daily sessions rather than all at once.

## What's covered

| Section | Entries |
|---|---|
| Java Design Patterns | All 23 GoF patterns — Java implementation, where each one already shows up in the Spring Framework, and when to actually reach for it |
| Java Collections | Collection/Map hierarchy, ArrayList vs LinkedList, HashSet/LinkedHashSet/TreeSet, HashMap internals (buckets, treeification) + LinkedHashMap/TreeMap/ConcurrentHashMap, Comparable vs Comparator, fail-fast iterators, ArrayDeque/PriorityQueue, Streams bridge |
| Spring Boot | IoC/DI, bean lifecycle, MVC request lifecycle, REST API design, exception handling, Spring Data JPA, AOP, Security (basics + JWT/OAuth2), WebFlux, Actuator/observability, config/profiles, transactions, caching, testing, Resilience4j |
| Microservice Patterns | API Gateway, Service Discovery, Circuit Breaker, Saga, CQRS, Event Sourcing, Strangler Fig, Sidecar, BFF, Database per Service, Sharding, Bulkhead, Rate Limiting, Outbox, Config Server, Health Checks, Distributed Tracing |
| Apache Kafka | Core concepts, producers, consumers & consumer groups, delivery semantics, Kafka Streams, Schema Registry, Dead Letter Queue, Spring Kafka integration |
| System Design Case Studies | URL Shortener, Rate Limiter, Notification System, Distributed Cache, E-Commerce Order Saga, Real-Time Chat |

Every entry is written to connect the concept to concrete Java/Spring code
and, where it fits naturally, to real enterprise patterns (Camunda sagas,
Kafka-based microservice integration, subscription/customer-style domains) —
not just abstract definitions.

## Running locally

No build tools, no npm install. Either:

```bash
# open directly
open index.html

# or serve it (recommended, avoids any local file:// quirks)
python3 -m http.server 8000
# then visit http://localhost:8000
```

## GitHub Page -> https://nitesh401.github.io/TheBlueprintVoyager/


## Adding or editing content

All content lives in `js/content/*.js`, one file per section. Each file
exports an array of entries onto `window.CONTENT.<section>`:

```js
window.CONTENT.spring = [
  {
    slug: "your-topic-slug",      // used in the URL: #/spring/your-topic-slug
    title: "Display Title",
    tagline: "One-line summary shown under the title.",
    md: `
## A markdown heading
Regular markdown, including \`inline code\` and fenced code blocks.
    `
  },
  // ...
];
```

To add a new section entirely: create `js/content/<key>.js` following the
same shape, add a `<script src="js/content/<key>.js">` tag in `index.html`
(before `js/app.js`), and register it in the `SECTION_META` array near the
top of `js/app.js`.

## Structure

```
.
├── index.html              — shell page (sidebar, search, content pane)
├── css/style.css            — all styling
├── js/app.js                 — routing, rendering, search, read-tracking
└── js/content/
    ├── patterns.js          — Java design patterns
    ├── collections.js       — Java Collections framework
    ├── spring.js            — Spring Boot
    ├── microservices.js     — microservice patterns
    ├── kafka.js             — Apache Kafka
    └── system-design.js     — system design case studies
```

## License

MIT — use, adapt, and extend freely for your own study reference.
