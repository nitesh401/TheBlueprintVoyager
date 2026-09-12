window.CONTENT = window.CONTENT || {};
window.CONTENT.spring = [
{
  slug: "ioc-and-di",
  title: "IoC Container & Dependency Injection",
  tagline: "The idea everything else in Spring is built on top of.",
  md: `
## The core idea
In plain Java, an object that needs a collaborator typically creates it itself
(\`new SubscriptionRepository()\`) — the object controls its own dependencies.
**Inversion of Control** flips that: something external (the Spring
container) creates and hands you your dependencies. **Dependency Injection**
is the mechanism by which it does that — constructor, setter, or field
injection.

\`\`\`java
@Service
public class SubscriptionService {
    private final SubscriptionRepository repository;
    private final SfdcClient sfdcClient;

    // constructor injection — Spring wires this automatically, no @Autowired
    // needed on the constructor if there's exactly one
    public SubscriptionService(SubscriptionRepository repository, SfdcClient sfdcClient) {
        this.repository = repository;
        this.sfdcClient = sfdcClient;
    }
}
\`\`\`

## Why constructor injection over field/setter injection
- Dependencies become \`final\` — impossible to construct the object in a
  half-wired state, and impossible to reassign a dependency after construction.
- Circular dependencies fail **at startup** with a clear error, instead of
  surfacing as a \`NullPointerException\` at runtime with field injection.
- Tests can construct the object with \`new SubscriptionService(mockRepo, mockClient)\`
  directly — no reflection, no Spring context needed for a plain unit test.

Field injection (\`@Autowired private SubscriptionRepository repository;\`) is
still common in older codebases and quick examples, but Spring's own docs
recommend constructor injection as the default.

## The container's job, concretely
At startup, Spring:
1. Scans for \`@Component\`/\`@Service\`/\`@Repository\`/\`@Controller\` classes
   (via \`@ComponentScan\`) and \`@Bean\` methods in \`@Configuration\` classes.
2. Builds a dependency graph and figures out creation order.
3. Instantiates each bean, injecting its dependencies.
4. Stores the fully-wired object graph in the \`ApplicationContext\`.

## Bean scopes
| Scope | Lifetime |
|---|---|
| \`singleton\` (default) | One instance per container, shared everywhere |
| \`prototype\` | New instance every time it's requested |
| \`request\` | One instance per HTTP request (web apps only) |
| \`session\` | One instance per HTTP session (web apps only) |

> Injecting a \`prototype\`-scoped bean into a \`singleton\`-scoped bean is a
> classic gotcha: the prototype bean is only created **once**, at the moment
> the singleton is wired — after that, the singleton holds the same
> "prototype" instance forever. Use \`ObjectProvider<T>\` or
> \`@Lookup\` if you genuinely need a fresh prototype instance per call.
`
},
{
  slug: "bean-lifecycle",
  title: "Bean Lifecycle & Configuration",
  tagline: "What actually happens between @SpringBootApplication and a ready-to-serve app.",
  md: `
## The lifecycle, in order
1. **Instantiation** — constructor called, dependencies injected.
2. **\`Aware\` interfaces** — if the bean implements \`BeanNameAware\`,
   \`ApplicationContextAware\`, etc., those callbacks fire.
3. **\`BeanPostProcessor.postProcessBeforeInitialization\`** — this is where
   \`@Autowired\`/\`@Value\` field injection and AOP proxy creation actually
   happen, under the hood.
4. **\`@PostConstruct\`** — your custom init logic.
5. Bean is now live and in the \`ApplicationContext\`.
6. **\`@PreDestroy\`** — runs on graceful shutdown, before the context closes.

\`\`\`java
@Component
public class KafkaConsumerRegistry {
    @PostConstruct
    void init() {
        log.info("Registering consumer group listeners");
    }

    @PreDestroy
    void shutdown() {
        log.info("Draining in-flight messages before shutdown");
    }
}
\`\`\`

## @Configuration and @Bean
For third-party classes you don't own (so you can't add \`@Component\` to
them), or when construction logic is non-trivial, define beans explicitly:
\`\`\`java
@Configuration
public class KafkaProducerConfig {
    @Bean
    public ProducerFactory<String, SubscriptionEvent> producerFactory() {
        Map<String, Object> config = new HashMap<>();
        config.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrapServers);
        config.put(ProducerConfig.ACKS_CONFIG, "all");
        return new DefaultKafkaProducerFactory<>(config);
    }

    @Bean
    public KafkaTemplate<String, SubscriptionEvent> kafkaTemplate(
            ProducerFactory<String, SubscriptionEvent> producerFactory) {
        return new KafkaTemplate<>(producerFactory);
    }
}
\`\`\`
Note the second \`@Bean\` method takes the first bean as a **parameter** —
Spring resolves that from the container rather than you calling
\`producerFactory()\` directly (which would bypass the container entirely for
a \`@Configuration(proxyBeanMethods = true)\`, the default).

## Auto-configuration, briefly
Spring Boot's \`@EnableAutoConfiguration\` (pulled in transitively by
\`@SpringBootApplication\`) scans \`META-INF/spring/...AutoConfiguration.imports\`
on the classpath and conditionally registers beans — e.g., if
\`spring-boot-starter-data-jpa\` and a JDBC driver are both on the classpath
*and* you haven't defined your own \`DataSource\` bean, Spring Boot configures
one for you automatically. \`@ConditionalOnMissingBean\`,
\`@ConditionalOnClass\`, and \`@ConditionalOnProperty\` are the annotations that
make this conditional wiring possible — and are exactly what you'd reach for
if you were writing your own Spring Boot starter.
`
},
{
  slug: "spring-mvc-request-lifecycle",
  title: "Spring MVC Request Lifecycle",
  tagline: "What happens between a client's HTTP request and your @RestController method.",
  md: `
## The path a request takes
1. **\`DispatcherServlet\`** receives the raw HTTP request — the single front
   controller for the whole application.
2. It consults **\`HandlerMapping\`** to find which controller method matches
   the URL, HTTP method, headers, etc.
3. It wraps the target controller in a **\`HandlerAdapter\`** (this is where
   your \`@RequestBody\` gets deserialized by an \`HttpMessageConverter\`,
   typically \`MappingJackson2HttpMessageConverter\`).
4. Registered **\`HandlerInterceptor\`**s run \`preHandle\` (auth checks, logging).
5. Your controller method executes.
6. The return value is serialized back to JSON/XML by an
   \`HttpMessageConverter\`, and interceptors' \`postHandle\`/\`afterCompletion\`
   run.
7. If an exception was thrown anywhere in 3–5, a
   \`HandlerExceptionResolver\` chain gets a chance to handle it —
   this is where \`@ExceptionHandler\`/\`@ControllerAdvice\` plug in.

## A typical controller
\`\`\`java
@RestController
@RequestMapping("/api/v1/subscriptions")
@RequiredArgsConstructor
public class SubscriptionController {

    private final SubscriptionService subscriptionService;

    @PostMapping
    public ResponseEntity<SubscriptionResponse> create(@Valid @RequestBody SubscriptionRequest request) {
        SubscriptionResponse response = subscriptionService.create(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @GetMapping("/{id}")
    public ResponseEntity<SubscriptionResponse> getById(@PathVariable String id) {
        return subscriptionService.findById(id)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}
\`\`\`

## @RestController vs @Controller
\`@RestController\` = \`@Controller\` + \`@ResponseBody\` on every method — the
return value is written straight to the HTTP response body (typically as
JSON), instead of being resolved as a view name for server-rendered HTML.
Virtually every method in a REST-API-only Spring Boot service uses
\`@RestController\`.

## Interceptors vs. Filters
Both let you run code around a request, but at different layers: a
**Servlet Filter** runs before the request even reaches \`DispatcherServlet\`
(part of the Servlet spec, framework-agnostic) — this is where Spring
Security's filter chain lives. A **\`HandlerInterceptor\`** runs inside Spring
MVC's dispatch, after handler mapping has already resolved *which*
controller will handle the request, so it has access to handler metadata a
plain filter doesn't.
`
},
{
  slug: "rest-api-design-validation",
  title: "REST API Design & Validation",
  tagline: "Resource modeling, status codes, and Bean Validation done right.",
  md: `
## Resource-oriented URLs
Model URLs around **nouns** (resources), use HTTP methods for the verb:
\`\`\`
GET    /subscriptions          → list
POST   /subscriptions          → create
GET    /subscriptions/{id}     → read one
PUT    /subscriptions/{id}     → full replace
PATCH  /subscriptions/{id}     → partial update
DELETE /subscriptions/{id}     → delete
GET    /customers/{id}/subscriptions  → nested resource (an subscription belongs to a customer)
\`\`\`
Avoid verbs in the path (\`/createSubscription\`) — that's RPC thinking leaking
into a REST API. Reserve query params for filtering/pagination/sorting
(\`GET /subscriptions?status=ACTIVE&page=0&size=20\`), not for identifying a
resource.

## Bean Validation (JSR-380 / Jakarta Validation)
\`\`\`java
public class SubscriptionRequest {
    @NotBlank(message = "customerId is required")
    private String customerId;

    @NotNull
    @Email
    private String email;

    @Min(1) @Max(10)
    private int seatCount;

    @Pattern(regexp = "^[A-Z]{2}-\\\\d{4}$", message = "profileId must match XX-0000")
    private String profileId;
}
\`\`\`
Trigger validation with \`@Valid\` on the controller parameter — Spring throws
\`MethodArgumentNotValidException\` automatically on failure, which you catch
once, globally, in a \`@ControllerAdvice\` (see the exception-handling note)
rather than checking manually in every method.

## Status codes that actually mean something
| Code | Use it for |
|---|---|
| 200 OK | Successful GET/PUT/PATCH |
| 201 Created | Successful POST that created a resource (include a \`Location\` header) |
| 204 No Content | Successful DELETE, or an action with no response body |
| 400 Bad Request | Validation failure, malformed request |
| 401 Unauthorized | Missing/invalid authentication |
| 403 Forbidden | Authenticated, but not allowed to do this |
| 404 Not Found | Resource doesn't exist |
| 409 Conflict | Duplicate resource, optimistic-lock conflict |
| 422 Unprocessable Entity | Well-formed request, semantically invalid |
| 500 Internal Server Error | Unhandled exception — should be rare and always logged |

## Versioning
URL versioning (\`/api/v1/subscriptions\`) is the simplest and most widely
understood approach and what most teams reach for by default. Header-based
versioning (\`Accept: application/vnd.company.v2+json\`) is more "correct" REST
but adds real complexity for client teams — pick URL versioning unless you
have a specific reason not to.
`
},
{
  slug: "exception-handling",
  title: "Centralized Exception Handling",
  tagline: "@ControllerAdvice + @ExceptionHandler: one place for every error response.",
  md: `
## The pattern
Instead of a try/catch in every controller method, define one class that
handles exceptions for the whole application (or a targeted subset of
controllers):

\`\`\`java
@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(SubscriptionNotFoundException.class)
    public ResponseEntity<ErrorResponse> handleNotFound(SubscriptionNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(new ErrorResponse("SUBSCRIPTION_NOT_FOUND", ex.getMessage()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleValidation(MethodArgumentNotValidException ex) {
        String detail = ex.getBindingResult().getFieldErrors().stream()
                .map(err -> err.getField() + ": " + err.getDefaultMessage())
                .collect(Collectors.joining("; "));
        return ResponseEntity.badRequest().body(new ErrorResponse("VALIDATION_FAILED", detail));
    }

    @ExceptionHandler(Exception.class) // catch-all — last resort
    public ResponseEntity<ErrorResponse> handleUnexpected(Exception ex) {
        log.error("Unhandled exception", ex);
        return ResponseEntity.internalServerError()
                .body(new ErrorResponse("INTERNAL_ERROR", "Something went wrong"));
    }
}
\`\`\`
\`@RestControllerAdvice\` = \`@ControllerAdvice\` + \`@ResponseBody\` — same
relationship as \`@RestController\`/\`@Controller\`.

## Design your own exception hierarchy
Don't let internal exceptions (a \`DataAccessException\`, a raw
\`WebClientResponseException\` from a downstream call) leak to callers as
opaque 500s. Wrap them at the service boundary into a small hierarchy that
maps cleanly to HTTP semantics:
\`\`\`java
public abstract class ApplicationException extends RuntimeException {
    public abstract HttpStatus getStatus();
    public abstract String getErrorCode();
}

public class SubscriptionNotFoundException extends ApplicationException {
    public HttpStatus getStatus() { return HttpStatus.NOT_FOUND; }
    public String getErrorCode() { return "SUBSCRIPTION_NOT_FOUND"; }
}
\`\`\`
Then a single generic handler in the \`@RestControllerAdvice\` can handle
\`ApplicationException\` and read the status/code straight off it — new
exception types don't need a new handler method.

## A consistent error body
Standardize the *shape* of every error response so client teams can parse it
generically, regardless of which exception fired:
\`\`\`json
{ "code": "VALIDATION_FAILED", "message": "email: must be a well-formed address", "timestamp": "2026-08-27T10:15:00Z", "path": "/api/v1/subscriptions" }
\`\`\`
`
},
{
  slug: "spring-data-jpa",
  title: "Spring Data JPA",
  tagline: "Repositories, query derivation, and the N+1 trap.",
  md: `
## The repository abstraction
\`\`\`java
public interface SubscriptionRepository extends JpaRepository<Subscription, Long> {

    // query derived from the method name — no SQL/JPQL written
    List<Subscription> findByCustomerIdAndStatus(String customerId, SubscriptionStatus status);

    // JPQL for anything the derivation naming convention can't express
    @Query("SELECT e FROM Subscription e WHERE e.createdDate < :cutoff AND e.status = 'PENDING'")
    List<Subscription> findStalePending(@Param("cutoff") LocalDateTime cutoff);

    // native SQL when you need vendor-specific features (e.g. Oracle hints)
    @Query(value = "SELECT * FROM subscription WHERE ROWNUM <= :limit", nativeQuery = true)
    List<Subscription> findTopN(@Param("limit") int limit);
}
\`\`\`
\`JpaRepository\` already provides \`save\`, \`findById\`, \`findAll\`, \`delete\`,
pagination (\`findAll(Pageable)\`), and more — you're only writing the queries
that are actually specific to your domain.

## The N+1 problem — the most common Spring Data JPA production bug
\`\`\`java
List<Customer> customers = customerRepository.findAll();  // 1 query
for (Customer c : customers) {
    c.getSubscriptions().size();   // triggers 1 query PER customer if lazy-loaded
}
\`\`\`
With 1,000 customers, that's 1,001 queries instead of 1 or 2. Fixes:
- **\`JOIN FETCH\`** in JPQL: \`SELECT c FROM Customer c JOIN FETCH c.subscriptions WHERE ...\`
- **\`@EntityGraph\`**: annotate the repository method to eagerly fetch named
  associations without hand-writing JPQL.
- **Batch fetching**: \`spring.jpa.properties.hibernate.default_batch_fetch_size=50\`
  turns N+1 lazy loads into \`ceil(N/50)\` queries using \`IN (...)\`, a good
  safety net even when you can't restructure every query.

## FetchType.LAZY should be your default
\`@ManyToOne\`/\`@OneToOne\` default to \`EAGER\`; \`@OneToMany\`/\`@ManyToMany\`
default to \`LAZY\`. In practice, set **every** association to
\`FetchType.LAZY\` explicitly and fetch what you need on purpose (via
\`JOIN FETCH\`/\`@EntityGraph\`) — implicit eager loading is how an innocuous
\`findById\` ends up pulling in half the object graph.

## Transactions and repositories
Every \`JpaRepository\` method already runs inside a transaction — Spring
Data wraps each call in \`@Transactional(readOnly = true)\` for reads and a
writable transaction for writes, by default, at the repository level. Your
\`@Service\` layer should still own the \`@Transactional\` boundary for any
method that calls **multiple** repository methods that must succeed or fail
together (see the transactions note for why boundary placement matters).
`
},
{
  slug: "aop",
  title: "Aspect-Oriented Programming (AOP)",
  tagline: "Cross-cutting concerns — logging, auditing, retries — without cluttering business logic.",
  md: `
## The problem AOP solves
Concerns like logging, security checks, performance timing, retries, and
auditing don't belong to any single class — they cut across many. Writing
them by hand in every method means duplicated code and an easy place to
forget them. AOP lets you declare "run this code around every method matching
this pattern," separately from the business logic itself.

## Core vocabulary
- **Aspect** — the class containing cross-cutting logic (\`@Aspect\`).
- **Join point** — a point in execution where an aspect *could* apply
  (in Spring AOP, always a method call).
- **Pointcut** — an expression selecting *which* join points an aspect
  applies to.
- **Advice** — the actual code that runs: \`@Before\`, \`@After\`,
  \`@AfterReturning\`, \`@AfterThrowing\`, \`@Around\` (the most powerful — it
  wraps the call and controls whether it even proceeds).

## Example: timing every service-layer call
\`\`\`java
@Aspect
@Component
public class PerformanceLoggingAspect {

    @Around("execution(* com.company.subscription.service..*(..))")
    public Object logExecutionTime(ProceedingJoinPoint pjp) throws Throwable {
        long start = System.currentTimeMillis();
        try {
            return pjp.proceed();               // actually invoke the real method
        } finally {
            long elapsed = System.currentTimeMillis() - start;
            log.info("{} took {}ms", pjp.getSignature().toShortString(), elapsed);
        }
    }
}
\`\`\`

## This is how @Transactional, @Cacheable, and @Async actually work
None of those annotations contain real logic themselves — they're markers
that Spring's AOP infrastructure looks for when deciding whether to wrap a
bean in a proxy (see the Proxy design pattern note). \`@Transactional\`'s
advice opens a transaction before \`proceed()\` and commits/rolls back after;
\`@Cacheable\`'s advice checks the cache before \`proceed()\` and only calls the
real method on a miss.

## The self-invocation gotcha
Because Spring AOP is proxy-based, an aspect (or \`@Transactional\`/
\`@Cacheable\`) only applies when the method is called **through the proxy** —
i.e., from outside the bean. Calling \`this.otherMethod()\` from inside the
same bean bypasses the proxy and the advice silently does nothing. This trips
up almost everyone at least once; the fix is usually to move the called
method to a separate bean, or inject a self-reference via
\`@Lazy @Autowired\` pointing back at the proxy.
`
},
{
  slug: "spring-security-basics",
  title: "Spring Security Fundamentals",
  tagline: "The filter chain, authentication vs. authorization, and securing REST endpoints.",
  md: `
## Authentication vs. authorization
- **Authentication** — who are you? (verifying credentials, producing a
  \`Authentication\` object held in the \`SecurityContext\`)
- **Authorization** — what are you allowed to do? (checking roles/authorities
  against the requested resource)

## The security filter chain
Spring Security inserts a chain of Servlet **Filters** in front of
\`DispatcherServlet\` (see the MVC lifecycle note for where this sits relative
to the rest of the request). A simplified, common ordering:
\`\`\`
SecurityContextPersistenceFilter → CsrfFilter → 
UsernamePasswordAuthenticationFilter / BearerTokenAuthenticationFilter → 
ExceptionTranslationFilter → FilterSecurityInterceptor (authorization decision)
\`\`\`
Each filter can short-circuit the chain (reject the request) or let it
continue — Chain of Responsibility (see the design-patterns section) in
action.

## Minimal REST API security config (Spring Security 6.x style)
\`\`\`java
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http
            .csrf(csrf -> csrf.disable())              // stateless APIs typically don't need CSRF
            .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/actuator/health", "/api/v1/public/**").permitAll()
                .requestMatchers(HttpMethod.DELETE, "/api/v1/**").hasRole("ADMIN")
                .anyRequest().authenticated()
            )
            .oauth2ResourceServer(oauth2 -> oauth2.jwt(Customizer.withDefaults()));
        return http.build();
    }
}
\`\`\`

## Method-level security
\`\`\`java
@PreAuthorize("hasRole('ADMIN') or #customerId == authentication.principal.customerId")
public SubscriptionResponse getSubscription(String customerId) { ... }
\`\`\`
\`@EnableMethodSecurity\` (or the older \`@EnableGlobalMethodSecurity\`) turns
this on — useful when authorization depends on the *arguments*, not just the
URL pattern, which \`requestMatchers\` in \`HttpSecurity\` can't express.

## Password storage
Never store or compare raw passwords. \`BCryptPasswordEncoder\` (or
\`Argon2PasswordEncoder\`) hashes with a per-password salt baked into the
output — \`passwordEncoder.matches(raw, storedHash)\` is how you verify, and
it's designed to be computationally expensive on purpose, to slow down
brute-force attacks.
`
},
{
  slug: "spring-security-jwt-oauth2",
  title: "Securing APIs with JWT & OAuth2",
  tagline: "Stateless authentication for microservices — how the token actually gets validated.",
  md: `
## Why stateless (JWT) auth for microservices
A traditional session-based login stores session state on the server —
which doesn't scale cleanly across many horizontally-scaled microservice
instances without a shared session store. A **JWT (JSON Web Token)** instead
encodes the user's identity and claims directly in a signed token that the
client presents on every request — any instance of any service can validate
it independently, with no shared state.

## Structure of a JWT
\`header.payload.signature\`, each base64url-encoded:
\`\`\`json
// header
{ "alg": "RS256", "typ": "JWT" }
// payload (claims)
{ "sub": "customer-1029", "roles": ["ADMIN"], "iss": "https://auth.company.com", "exp": 1735689600 }
\`\`\`
The signature is what makes it trustworthy — anyone can *read* the base64
payload (it is **not** encrypted), but only the issuer's private key could
have produced a signature that validates against the public key.

## Resource server config (validating tokens from an external IdP)
This is the typical shape when your microservice trusts tokens issued by
something like Auth0, Keycloak, or Okta rather than issuing its own:
\`\`\`yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://your-tenant.auth0.com/
\`\`\`
With just that config, Spring Security automatically fetches the issuer's
public signing keys (via its \`.well-known/openid-configuration\` and JWKS
endpoint), validates the signature, expiry, and issuer on every incoming
request, and populates \`SecurityContext\` — no custom filter needed.

## Mapping claims to Spring authorities
By default Spring looks for a \`scope\`/\`scp\` claim. Custom claims (like a
\`roles\` array from Auth0) need an explicit converter:
\`\`\`java
@Bean
public JwtAuthenticationConverter jwtAuthenticationConverter() {
    var grantedAuthoritiesConverter = new JwtGrantedAuthoritiesConverter();
    grantedAuthoritiesConverter.setAuthoritiesClaimName("roles");
    grantedAuthoritiesConverter.setAuthorityPrefix("ROLE_");

    var converter = new JwtAuthenticationConverter();
    converter.setJwtGrantedAuthoritiesConverter(grantedAuthoritiesConverter);
    return converter;
}
\`\`\`

## OAuth2 grant types, briefly
- **Authorization Code** — the standard flow for user-facing apps (browser
  redirect to the IdP login page, code exchanged for a token server-side).
- **Client Credentials** — service-to-service, no user involved: your
  microservice authenticates as itself to call another service or an
  external API (e.g., calling Auth0's management API to create a shell
  account).
- **Refresh Token** — exchange a long-lived refresh token for a new
  short-lived access token without re-prompting the user to log in.
`
},
{
  slug: "spring-webflux",
  title: "Spring WebFlux & Reactive Programming",
  tagline: "When (and why) to trade the servlet model for non-blocking I/O.",
  md: `
## The problem it solves
Classic Spring MVC is **thread-per-request**: each request occupies a thread
from a pool for its entire duration, including while it's blocked waiting on
a slow downstream call or a database query. Under heavy I/O-bound load, you
exhaust the thread pool even though the CPU is mostly idle, just waiting.
WebFlux uses a small, fixed number of **event-loop threads** and never blocks
them — a thread picks up other work while waiting on I/O, and comes back
when the result is ready.

## Mono and Flux
- \`Mono<T>\` — 0 or 1 result (like a reactive \`Optional\`/\`CompletableFuture\`).
- \`Flux<T>\` — 0..N results, a reactive stream.

\`\`\`java
@RestController
public class SubscriptionController {
    private final WebClient sfdcClient;

    @GetMapping("/subscriptions/{id}/enriched")
    public Mono<EnrichedSubscription> getEnriched(@PathVariable String id) {
        return subscriptionService.findById(id)                       // Mono<Subscription>
                .flatMap(subscription -> sfdcClient.get()
                        .uri("/customers/{id}", subscription.getCustomerId())
                        .retrieve()
                        .bodyToMono(SfdcCustomer.class)
                        .map(customer -> EnrichedSubscription.of(subscription, customer)))
                .switchIfEmpty(Mono.error(new SubscriptionNotFoundException(id)));
    }
}
\`\`\`
Nothing here blocks a thread — \`flatMap\` composes the async call to SFDC
without ever calling \`.block()\`.

## WebClient — the reactive replacement for RestTemplate
\`RestTemplate\` is now in maintenance mode; \`WebClient\` is the modern choice
for **outbound** HTTP calls even inside a traditional (non-reactive) Spring
MVC application — you can call \`.block()\` once at the boundary of a
blocking MVC controller to get a synchronous result when you don't need full
end-to-end reactive plumbing.

## When to actually use WebFlux (and when not to)
Reach for it when a service is genuinely **I/O-bound** and calls many
downstream services/databases concurrently — an API gateway or an
aggregation/orchestration layer benefits the most. Skip it for typical
CRUD services backed by JPA/Hibernate, which is fundamentally **blocking**
(R2DBC is the reactive alternative, but the ecosystem and tooling are far
less mature than JPA's) — mixing blocking JDBC calls into WebFlux code
defeats the entire point and can be worse than plain MVC, because you can
accidentally block the small event-loop thread pool.
`
},
{
  slug: "actuator-observability",
  title: "Actuator & Observability",
  tagline: "Health checks, metrics, and making a service's internals visible in production.",
  md: `
## What Actuator gives you out of the box
Add \`spring-boot-starter-actuator\` and get a set of production-ready
endpoints for free:
| Endpoint | Purpose |
|---|---|
| \`/actuator/health\` | Liveness/readiness — aggregates all \`HealthIndicator\`s |
| \`/actuator/metrics\` | JVM, HTTP, DataSource, and custom metrics |
| \`/actuator/info\` | Build/version metadata you configure |
| \`/actuator/env\` | Resolved configuration properties (sanitized) |
| \`/actuator/loggers\` | View/change log levels **at runtime**, no redeploy |
| \`/actuator/prometheus\` | Metrics in Prometheus scrape format (needs \`micrometer-registry-prometheus\`) |

Most of these should be locked down or disabled in production
(\`management.endpoints.web.exposure.include\`) — \`/actuator/env\` in
particular can leak configuration you don't want publicly visible.

## Custom health indicators
\`\`\`java
@Component
public class SfdcHealthIndicator implements HealthIndicator {
    private final SfdcClient sfdcClient;

    public Health health() {
        try {
            sfdcClient.ping();
            return Health.up().withDetail("sfdc", "reachable").build();
        } catch (Exception e) {
            return Health.down(e).build();
        }
    }
}
\`\`\`
This is what feeds \`/actuator/health\` — and it's a real-world Composite
pattern (see the design-patterns section): the top-level health status is an
aggregation of every registered indicator.

## Liveness vs. readiness
Kubernetes cares about these as **separate** probes:
- **Liveness** — is the process healthy, or should Kubernetes restart the
  pod? A deadlocked JVM should fail liveness.
- **Readiness** — is the app ready to accept traffic *right now*? A service
  still warming its cache, or that's lost connectivity to a critical
  downstream dependency, should fail readiness (removed from the load
  balancer) without being restarted.

Spring Boot exposes both natively: \`/actuator/health/liveness\` and
\`/actuator/health/readiness\`, enabled via
\`management.endpoint.health.probes.enabled=true\`.

## Micrometer — the metrics facade
Micrometer is to metrics what SLF4J is to logging: a vendor-neutral facade.
You instrument with Micrometer's API; the actual backend (Prometheus,
Datadog, **Dynatrace**, CloudWatch) is a swappable registry implementation —
so switching observability vendors doesn't mean rewriting instrumentation
code.
\`\`\`java
@Timed(value = "subscription.creation.time")
public SubscriptionResponse create(SubscriptionRequest req) { ... }
\`\`\`
`
},
{
  slug: "profiles-config",
  title: "Profiles & Externalized Configuration",
  tagline: "One artifact, many environments — the 12-factor way to configure a Spring Boot app.",
  md: `
## The config precedence order (highest wins)
Spring Boot resolves properties from many sources, layered in a defined
order — roughly, from highest to lowest precedence:
1. Command-line arguments (\`--server.port=8081\`)
2. \`SPRING_APPLICATION_JSON\` environment variable
3. Environment variables (\`SERVER_PORT=8081\`)
4. \`application-{profile}.yml\` (profile-specific, active profile only)
5. \`application.yml\` (base config)
6. \`@PropertySource\` on \`@Configuration\` classes
7. Default values set in code

This is exactly what lets the same JAR run correctly in dev, staging, and
prod with zero code changes — only the environment around it changes.

## Profiles
\`\`\`yaml
# application.yml — shared defaults
spring:
  application:
    name: subscription-service

---
# application-dev.yml
spring:
  config:
    activate:
      on-profile: dev
  datasource:
    url: jdbc:h2:mem:testdb
logging:
  level:
    com.company: DEBUG

---
# application-prod.yml
spring:
  config:
    activate:
      on-profile: prod
  datasource:
    url: \${DB_URL}          # pulled from environment — never hard-code prod secrets
logging:
  level:
    com.company: INFO
\`\`\`
Activate with \`SPRING_PROFILES_ACTIVE=prod\` (env var) or
\`--spring.profiles.active=prod\` (command-line arg) — never bake the active
profile into the JAR itself.

## Type-safe configuration with @ConfigurationProperties
Preferred over scattering \`@Value("\${...}")\` across many classes — one
class, validated at startup:
\`\`\`java
@ConfigurationProperties(prefix = "sfdc")
@Validated
public record SfdcProperties(
    @NotBlank String baseUrl,
    @NotBlank String clientId,
    @Min(1000) int timeoutMs
) {}
\`\`\`
\`\`\`yaml
sfdc:
  base-url: https://company.my.salesforce.com
  client-id: \${SFDC_CLIENT_ID}
  timeout-ms: 5000
\`\`\`
If \`sfdc.timeout-ms\` is missing or \`base-url\` is blank, the app **fails to
start** with a clear message — far better than discovering a missing config
value in production three weeks later, the first time that code path runs.

## Secrets
Never commit secrets to \`application.yml\` in source control, even in a
"dev" file. Use environment variables injected by your deployment platform,
or a secrets manager (Azure Key Vault, AWS Secrets Manager, HashiCorp Vault) —
\`spring-cloud-azure-starter-keyvault\` and equivalents let Spring Boot pull
these in at startup as if they were ordinary properties.
`
},
{
  slug: "transactions-propagation",
  title: "Transactions & Propagation",
  tagline: "@Transactional, isolation levels, and why boundary placement matters.",
  md: `
## The basic annotation
\`\`\`java
@Service
public class SubscriptionService {

    @Transactional
    public void createWithCustomer(SubscriptionRequest req) {
        Customer customer = customerRepository.save(toCustomer(req));
        subscriptionRepository.save(toSubscription(req, customer));
        // if the second save throws, the first is rolled back too —
        // both happen in one atomic database transaction
    }
}
\`\`\`
Remember from the AOP note: this works via a proxy wrapping the bean, which
means it only takes effect on calls **from outside the bean**, and only on
\`public\` methods by default.

## Propagation — what happens when a @Transactional method calls another
| Propagation | Behavior |
|---|---|
| \`REQUIRED\` (default) | Join the existing transaction if one is active, else start a new one |
| \`REQUIRES_NEW\` | Always start a **new**, independent transaction — suspends any existing one |
| \`NESTED\` | Start a savepoint within the existing transaction (can roll back to just that point) |
| \`SUPPORTS\` | Join if a transaction exists, otherwise run non-transactionally |
| \`MANDATORY\` | Must already be inside a transaction, or throw |
| \`NOT_SUPPORTED\` | Suspend any existing transaction and run without one |

\`REQUIRES_NEW\` matters in practice for things like audit logging: you want
the audit record to persist **even if** the outer business transaction rolls
back.
\`\`\`java
@Transactional(propagation = Propagation.REQUIRES_NEW)
public void logAuditEvent(String eventType, String entityId) {
    auditRepository.save(new AuditEvent(eventType, entityId, Instant.now()));
}
\`\`\`

## Isolation levels — what one transaction can see of another's uncommitted work
| Level | Prevents |
|---|---|
| \`READ_UNCOMMITTED\` | Nothing — dirty reads possible (rarely used) |
| \`READ_COMMITTED\` | Dirty reads (most databases' default, including PostgreSQL and Oracle) |
| \`REPEATABLE_READ\` | Dirty reads + non-repeatable reads (MySQL/InnoDB's default) |
| \`SERIALIZABLE\` | Everything — full isolation, at the cost of concurrency/throughput |

## The self-invocation trap, again
\`\`\`java
@Service
public class SubscriptionService {
    public void process(SubscriptionRequest req) {
        this.createWithCustomer(req);  // BUG: bypasses the proxy — no transaction applied!
    }
    @Transactional
    public void createWithCustomer(SubscriptionRequest req) { ... }
}
\`\`\`
This is the single most common way \`@Transactional\` "silently doesn't work"
in real codebases — same root cause as the AOP self-invocation gotcha.

## Read-only transactions
\`@Transactional(readOnly = true)\` isn't just documentation — Hibernate uses
it to skip dirty-checking overhead, and some drivers use it to route reads to
a replica. Apply it to query methods as a matter of habit.
`
},
{
  slug: "caching",
  title: "Caching with Spring",
  tagline: "@Cacheable, cache eviction, and where a local cache stops being enough.",
  md: `
## The annotation-driven model
\`\`\`java
@Service
public class ReferenceDataService {

    @Cacheable(value = "countryCodes", key = "#iso3")
    public CountryCode lookup(String iso3) {
        return countryCodeRepository.findByIso3(iso3)  // only runs on a cache miss
                .orElseThrow(() -> new NotFoundException(iso3));
    }

    @CacheEvict(value = "countryCodes", key = "#code.iso3")
    public void update(CountryCode code) {
        countryCodeRepository.save(code);
    }

    @CachePut(value = "countryCodes", key = "#result.iso3")
    public CountryCode create(CountryCode code) {
        return countryCodeRepository.save(code);  // always runs, then updates the cache
    }
}
\`\`\`
This is a Proxy pattern application (see the design-patterns section) — the
proxy intercepts the call, checks the cache, and only invokes the real method
on a miss.

## @Cacheable vs. @CachePut vs. @CacheEvict
- **\`@Cacheable\`** — skip the method entirely on a cache hit.
- **\`@CachePut\`** — always run the method, but update the cache with the
  result (typical for writes that should refresh the cached value).
- **\`@CacheEvict\`** — remove an entry (or, with \`allEntries = true\`, clear
  the whole cache) — typical for deletes.

## The default cache is in-memory — and that's the catch
\`spring-boot-starter-cache\` with no further config gives you a simple
\`ConcurrentHashMap\`-backed cache **per instance**. That's fine for
read-mostly reference data, but breaks down the moment you scale to multiple
instances: instance A updates a value, instance B's cache is now stale with
no way to know it needs invalidating.

## Distributed caching
For anything that needs to be consistent across instances, back the cache
with **Redis** (\`spring-boot-starter-data-redis\` + \`spring.cache.type=redis\`)
— the \`@Cacheable\` annotations don't change at all, only the configured
\`CacheManager\` implementation does, which is itself a clean real-world
Strategy pattern application.

## Cache invalidation strategy — the genuinely hard part
- **TTL (time-to-live)** — simplest, accept some staleness window.
- **Write-through** — update the cache synchronously whenever the source of
  truth changes (what \`@CachePut\`/\`@CacheEvict\` do).
- **Event-driven invalidation** — publish a Kafka event on write, have every
  instance's cache listener evict on receipt; necessary when writes can
  happen from *outside* the service that owns the cache (a different service
  updating shared reference data, for instance).
`
},
{
  slug: "testing-spring-boot",
  title: "Testing Spring Boot Applications",
  tagline: "Slice tests, @SpringBootTest, and Testcontainers — picking the right layer.",
  md: `
## The testing pyramid, Spring-Boot-flavored
Prefer narrow, fast tests over broad, slow ones — most of your test suite
should be unit tests with zero Spring context involved at all.

## Plain unit test — no Spring context
\`\`\`java
class SubscriptionServiceTest {
    private final SubscriptionRepository repository = mock(SubscriptionRepository.class);
    private final SfdcClient sfdcClient = mock(SfdcClient.class);
    private final SubscriptionService service = new SubscriptionService(repository, sfdcClient);

    @Test
    void createsSubscriptionWhenSfdcMatchFound() {
        when(sfdcClient.lookup(any())).thenReturn(SfdcMatch.found("C-1029"));
        service.create(validRequest());
        verify(repository).save(any(Subscription.class));
    }
}
\`\`\`
Fast (milliseconds, no Spring startup) because constructor injection (see
that note) makes the class trivially constructible with mocks.

## Slice tests — load only the relevant part of the context
| Annotation | Loads |
|---|---|
| \`@WebMvcTest(SubscriptionController.class)\` | MVC infrastructure + one controller, mocks the service layer |
| \`@DataJpaTest\` | JPA/Hibernate + an embedded/test database, repositories only |
| \`@JsonTest\` | Just Jackson serialization config |
| \`@RestClientTest\` | \`RestTemplate\`/\`WebClient\` config for testing outbound HTTP clients |

\`\`\`java
@WebMvcTest(SubscriptionController.class)
class SubscriptionControllerTest {
    @Autowired MockMvc mockMvc;
    @MockBean SubscriptionService subscriptionService; // real service not loaded

    @Test
    void returns201OnCreate() throws Exception {
        when(subscriptionService.create(any())).thenReturn(sampleResponse());
        mockMvc.perform(post("/api/v1/subscriptions")
                .contentType(MediaType.APPLICATION_JSON)
                .content(validRequestJson()))
            .andExpect(status().isCreated());
    }
}
\`\`\`

## @SpringBootTest — the full context, sparingly
Loads the entire application context, including embedded web server if
\`webEnvironment = RANDOM_PORT\`. Reserve this for true integration tests —
it's an order of magnitude slower than a slice test, so a large suite of
these will make your build painfully slow.

## Testcontainers — real dependencies, disposable
Instead of mocking the database or pointing tests at a shared dev database,
spin up a real, throwaway PostgreSQL/Kafka container for the test run:
\`\`\`java
@SpringBootTest
@Testcontainers
class SubscriptionRepositoryIntegrationTest {
    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16");

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
    }
}
\`\`\`
This catches real dialect-specific SQL issues (native queries, Oracle-
specific behavior) that an in-memory H2 database would silently paper over —
a common false sense of security in JPA test suites.
`
},
{
  slug: "resilience-patterns-spring",
  title: "Resilience4j with Spring Boot",
  tagline: "Circuit breakers, retries, and rate limiters — configured, not hand-coded.",
  md: `
## Why not just try/catch with a manual retry loop
You can hand-roll retry logic, but you'll eventually reinvent (badly) circuit
breaking, exponential backoff with jitter, bulkheading, and metrics — all of
which Resilience4j already provides as configuration, with clean Spring Boot
integration via \`resilience4j-spring-boot3\`.

## Circuit breaker
\`\`\`java
@Service
public class SfdcClient {

    @CircuitBreaker(name = "sfdc", fallbackMethod = "lookupFallback")
    public SfdcMatch lookup(CustomerRequest req) {
        return restClient.post().uri("/lookup").body(req).retrieve().body(SfdcMatch.class);
    }

    private SfdcMatch lookupFallback(CustomerRequest req, Exception ex) {
        log.warn("SFDC lookup failed, falling back to not-found", ex);
        return SfdcMatch.notFound();
    }
}
\`\`\`
\`\`\`yaml
resilience4j:
  circuitbreaker:
    instances:
      sfdc:
        sliding-window-size: 20
        failure-rate-threshold: 50      # open the circuit after 50% of the last 20 calls fail
        wait-duration-in-open-state: 30s
        permitted-number-of-calls-in-half-open-state: 5
\`\`\`
See the microservice-patterns section for the full mechanics of how the
circuit breaker's closed/open/half-open states behave.

## Retry with exponential backoff
\`\`\`yaml
resilience4j:
  retry:
    instances:
      sfdc:
        max-attempts: 3
        wait-duration: 500ms
        exponential-backoff-multiplier: 2   # 500ms, 1000ms, 2000ms
        retry-exceptions:
          - java.net.SocketTimeoutException
        ignore-exceptions:
          - com.company.exception.ValidationException  # never retry a 4xx-equivalent
\`\`\`
Only retry **transient, idempotent** failures — retrying a request that
already partially succeeded server-side (e.g., "create customer" without
idempotency handling) can create duplicates.

## Stacking annotations — order matters
\`\`\`java
@CircuitBreaker(name = "sfdc", fallbackMethod = "fallback")
@Retry(name = "sfdc")
@RateLimiter(name = "sfdc")
public SfdcMatch lookup(CustomerRequest req) { ... }
\`\`\`
Resilience4j applies these outside-in as configured (Circuit Breaker wraps
Retry wraps Rate Limiter, by annotation order here) — each is itself an AOP
advice, another real-world Proxy/Decorator stack.

## Bulkhead
Limits concurrent calls to a downstream dependency so a slow SFDC doesn't
exhaust the thread pool shared by calls to *other* downstreams — isolating
failure the way bulkheads isolate flooding in a ship's hull. See the
microservice-patterns section for the full pattern.
`
},
];
