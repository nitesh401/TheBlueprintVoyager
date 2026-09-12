window.CONTENT = window.CONTENT || {};
window.CONTENT.patterns = [
{
  slug: "singleton",
  title: "Singleton",
  tagline: "Creational — one instance, one global access point.",
  md: `
## Intent
Ensure a class has exactly one instance and provide a single, well-known point of
access to it. Classic uses: a connection pool, a logging facade, a configuration
object read thousands of times per request.

## Java
\`\`\`java
public final class ConnectionPool {
    private static final ConnectionPool INSTANCE = new ConnectionPool();

    private ConnectionPool() { /* expensive setup */ }

    public static ConnectionPool getInstance() {
        return INSTANCE;
    }
}
\`\`\`
Eager initialization (above) is thread-safe for free because the JVM class-loader
guarantees the static field is set exactly once. For lazy initialization, use the
**initialization-on-demand holder** idiom instead of double-checked locking — it's
simpler and just as thread-safe:
\`\`\`java
public final class ConnectionPool {
    private ConnectionPool() {}
    private static class Holder {
        static final ConnectionPool INSTANCE = new ConnectionPool();
    }
    public static ConnectionPool getInstance() {
        return Holder.INSTANCE;
    }
}
\`\`\`

## Where you've already used it
Every \`@Bean\` and \`@Component\` in Spring is a singleton **by default** — the
container manages one instance per bean definition and hands out the same object
to every \`@Autowired\` field. You almost never hand-write a Singleton in Spring
code because \`ApplicationContext\` is doing it for you.

> Watch out: a hand-rolled singleton that holds mutable state becomes a hidden
> shared-state bug the moment your app goes multi-threaded — which for a Spring
> Boot app is immediately. Prefer stateless singletons, or use \`@Scope("prototype")\`
> when you genuinely need per-request instances.

## When to reach for it
- One shared, expensive-to-create resource (thread pool, cache, pool of DB connections).
- You need a single source of truth for global config.
- **Avoid** it as a substitute for dependency injection — a hand-written singleton
  is a hidden global and makes unit testing much harder than an injected bean.
`
},
{
  slug: "factory-method",
  title: "Factory Method",
  tagline: "Creational — defer object creation to subclasses.",
  md: `
## Intent
Define an interface for creating an object, but let subclasses decide which class
to instantiate. It decouples client code from concrete classes.

## Java
\`\`\`java
public interface NotificationChannel {
    void send(String message);
}

public abstract class NotificationCreator {
    protected abstract NotificationChannel createChannel();

    public void notifyUser(String message) {
        NotificationChannel channel = createChannel();
        channel.send(message);
    }
}

public class EmailNotificationCreator extends NotificationCreator {
    protected NotificationChannel createChannel() { return new EmailChannel(); }
}

public class SmsNotificationCreator extends NotificationCreator {
    protected NotificationChannel createChannel() { return new SmsChannel(); }
}
\`\`\`

## Where you've already used it
Spring's \`BeanFactory\` is, by name and by design, a factory-method implementation
— \`getBean(Class<T>)\` hides which concrete class gets instantiated. On a real
project, a \`NotificationFactory\` that picks between an "email" service and an
"SFDC customer-shell" creation path based on a type flag is the same shape: the
caller asks for "a notifier" and doesn't know or care which concrete class comes
back.

## Factory Method vs. simple static factory
A plain static factory method (\`Notification.of(type)\`) solves 80% of the same
problem with far less ceremony and is what most Spring codebases actually use —
reserve the full GoF pattern (subclassing the creator) for cases where the
*creation logic itself* needs to vary by subclass, not just the returned type.
`
},
{
  slug: "abstract-factory",
  title: "Abstract Factory",
  tagline: "Creational — families of related objects, created together.",
  md: `
## Intent
Provide an interface for creating **families** of related objects without
specifying their concrete classes. Where Factory Method creates one product,
Abstract Factory creates a coordinated set.

## Java
\`\`\`java
public interface CloudResourceFactory {
    Database createDatabase();
    MessageQueue createQueue();
}

public class AwsResourceFactory implements CloudResourceFactory {
    public Database createDatabase() { return new RdsDatabase(); }
    public MessageQueue createQueue() { return new SqsQueue(); }
}

public class AzureResourceFactory implements CloudResourceFactory {
    public Database createDatabase() { return new AzureSqlDatabase(); }
    public MessageQueue createQueue() { return new ServiceBusQueue(); }
}
\`\`\`
The client only ever depends on \`CloudResourceFactory\` — swapping cloud providers
means swapping one factory implementation, and every product it creates stays
mutually compatible.

## Where it shows up
JDBC's \`DataSource\` plus driver-specific \`Connection\`/\`Statement\`/\`ResultSet\`
implementations is a textbook Abstract Factory: an Oracle \`DataSource\` hands you
an Oracle \`Connection\` that in turn hands you Oracle-flavored \`Statement\`
objects, and your code never names the Oracle classes directly. Spring's
various \`*AutoConfiguration\` classes that switch between embedded/external
databases based on classpath contents follow the same idea at a framework
level.

## When to reach for it
Use it when a system must stay portable across multiple **families** of
related products (multiple databases, multiple cloud providers, multiple UI
toolkits) and you want to guarantee the pieces you pick are compatible with
each other. If you only ever create one kind of object, Factory Method is
simpler and sufficient.
`
},
{
  slug: "builder",
  title: "Builder",
  tagline: "Creational — construct complex objects step by step.",
  md: `
## Intent
Separate the construction of a complex object from its representation, so the
same construction process can produce different representations — and so
callers aren't forced through a telescoping constructor.

## Java
\`\`\`java
public class SubscriptionRequest {
    private final String customerId;
    private final String profileId;
    private final boolean createShellAccount;

    private SubscriptionRequest(Builder b) {
        this.customerId = b.customerId;
        this.profileId = b.profileId;
        this.createShellAccount = b.createShellAccount;
    }

    public static class Builder {
        private String customerId;
        private String profileId;
        private boolean createShellAccount;

        public Builder customerId(String v) { this.customerId = v; return this; }
        public Builder profileId(String v) { this.profileId = v; return this; }
        public Builder createShellAccount(boolean v) { this.createShellAccount = v; return this; }
        public SubscriptionRequest build() { return new SubscriptionRequest(this); }
    }
}

SubscriptionRequest req = new SubscriptionRequest.Builder()
        .customerId("C-1029")
        .profileId("P-88")
        .createShellAccount(true)
        .build();
\`\`\`

## Where you've already used it
Lombok's \`@Builder\` generates exactly this boilerplate — if your DTOs use
\`@Builder\`, you've been using this pattern daily. Spring's
\`UriComponentsBuilder\`, \`ResponseEntity.BodyBuilder\` (\`ResponseEntity.ok()...\`),
and \`MockMvcRequestBuilders\` in tests are all fluent Builders in the framework
itself.

## Builder vs. constructor overloading
Once a class has more than ~4 optional fields, a telescoping constructor
(\`new Foo(a, b, null, null, true, null)\`) becomes unreadable and error-prone —
readers can't tell which \`null\` means what. Builder trades a bit of boilerplate
for named, order-independent, immutable construction, which matters a lot for
request/response DTOs that cross a REST boundary.
`
},
{
  slug: "prototype",
  title: "Prototype",
  tagline: "Creational — clone existing objects instead of building from scratch.",
  md: `
## Intent
Specify the kind of object to create using a prototypical instance, and create
new objects by copying it. Useful when object creation is expensive relative to
copying, or when you need many near-identical variants of a base configuration.

## Java
\`\`\`java
public class NotificationTemplate implements Cloneable {
    private String subject;
    private String body;
    private Map<String, String> placeholders = new HashMap<>();

    @Override
    public NotificationTemplate clone() {
        NotificationTemplate copy = new NotificationTemplate();
        copy.subject = this.subject;
        copy.body = this.body;
        copy.placeholders = new HashMap<>(this.placeholders); // deep-copy the mutable part
        return copy;
    }
}

NotificationTemplate base = loadDefaultTemplate();
NotificationTemplate perUser = base.clone();
perUser.placeholders.put("firstName", "Nitesh");
\`\`\`
The critical detail is **deep vs. shallow copy** — Java's default \`Object.clone()\`
is a shallow field-by-field copy, so any mutable field (a \`List\`, \`Map\`, or
nested object) must be explicitly copied in your \`clone()\` override, or two
"independent" clones will silently share state.

## Where it shows up
Spring's \`BeanUtils.copyProperties()\` and MapStruct-generated mappers solve a
closely related problem (copying a populated object's state into a new one) for
DTO-to-entity conversion. Prototype itself is less common in day-to-day Spring
work than the other creational patterns — it earns its keep mainly when object
graphs are expensive to rebuild (e.g., a parsed/validated document template) and
you need many independently-mutable copies of a known-good baseline.
`
},
{
  slug: "adapter",
  title: "Adapter",
  tagline: "Structural — make an incompatible interface fit the one you need.",
  md: `
## Intent
Convert the interface of a class into another interface clients expect. Adapter
lets classes work together that couldn't otherwise because of interface
incompatibility — without modifying either side.

## Java
\`\`\`java
// Third-party legacy SDK you can't change
public class LegacyPassportValidator {
    public int validate(String passportNumber) { /* returns 0/1/2 */ }
}

// Interface your service actually wants to program against
public interface PassportValidationService {
    ValidationResult validate(PassportDetails details);
}

public class LegacyPassportValidatorAdapter implements PassportValidationService {
    private final LegacyPassportValidator legacy;

    public LegacyPassportValidatorAdapter(LegacyPassportValidator legacy) {
        this.legacy = legacy;
    }

    @Override
    public ValidationResult validate(PassportDetails details) {
        int code = legacy.validate(details.getPassportNumber());
        return switch (code) {
            case 1 -> ValidationResult.VALID;
            case 2 -> ValidationResult.EXPIRED;
            default -> ValidationResult.INVALID;
        };
    }
}
\`\`\`

## Where you've already used it
Any time you wrap a third-party client (an SFDC SDK, an Auth0 SDK, an old
JAX-RS-era service) behind your own interface so the rest of the codebase never
sees the vendor's types — that wrapper is an Adapter. Spring's
\`HandlerAdapter\` hierarchy adapts different controller styles (annotated
\`@Controller\`, \`HttpRequestHandler\`, etc.) to a single dispatch mechanism inside
\`DispatcherServlet\`, and \`JdbcTemplate\` adapts checked \`SQLException\`s into
Spring's unchecked \`DataAccessException\` hierarchy.

## Adapter vs. Facade
Both wrap something else, but for different reasons: Adapter changes an
interface to match what the client expects (one-to-one wrapping, no interface
change on the client side); Facade simplifies a **complex subsystem** with many
interfaces into one easy entry point. If you're translating one interface into
another shape, it's Adapter; if you're hiding complexity behind a simpler API,
it's Facade.
`
},
{
  slug: "bridge",
  title: "Bridge",
  tagline: "Structural — decouple an abstraction from its implementation so both vary independently.",
  md: `
## Intent
Split a class hierarchy in two: an abstraction hierarchy and an implementation
hierarchy, connected by composition rather than inheritance. This avoids the
"class explosion" you get when a feature has two independent dimensions of
variation (e.g., notification *type* × delivery *channel*).

## Java
\`\`\`java
public interface MessageSender {
    void send(String to, String body);
}
public class EmailSender implements MessageSender { public void send(String to, String body) {/*...*/} }
public class SmsSender implements MessageSender { public void send(String to, String body) {/*...*/} }

public abstract class Notification {
    protected final MessageSender sender;
    protected Notification(MessageSender sender) { this.sender = sender; }
    public abstract void notify(String recipient);
}

public class UrgentNotification extends Notification {
    public UrgentNotification(MessageSender sender) { super(sender); }
    public void notify(String recipient) { sender.send(recipient, "[URGENT] " + buildBody()); }
}
\`\`\`
Without the bridge, you'd need \`UrgentEmailNotification\`,
\`UrgentSmsNotification\`, \`RoutineEmailNotification\`... — a class per
combination. With it, notification *kinds* and delivery *channels* each grow
independently.

## Where it shows up
JDBC itself is a Bridge: \`java.sql.Driver\` is the implementation hierarchy
(one per database vendor), and your application code programs against the
abstraction (\`Connection\`, \`Statement\`) without caring which driver is
plugged in underneath. SLF4J is the same idea for logging — SLF4J is the
abstraction, Logback/Log4j2 are swappable implementations wired in at deploy
time.

## When to reach for it
Reach for Bridge specifically when you notice **two independent axes of
variation** on the same feature — not just "many subclasses," but subclasses
that vary along two unrelated dimensions at once.
`
},
{
  slug: "composite",
  title: "Composite",
  tagline: "Structural — treat individual objects and groups of objects uniformly.",
  md: `
## Intent
Compose objects into tree structures to represent part-whole hierarchies, so
client code can treat a single leaf and a whole branch through the same
interface.

## Java
\`\`\`java
public interface ApprovalStep {
    boolean approve(RequestContext ctx);
}

public class SingleApproverStep implements ApprovalStep {
    private final String approverRole;
    public boolean approve(RequestContext ctx) { return ctx.hasApproval(approverRole); }
}

public class CompositeApprovalStep implements ApprovalStep {
    private final List<ApprovalStep> steps = new ArrayList<>();
    public CompositeApprovalStep add(ApprovalStep step) { steps.add(step); return this; }

    @Override
    public boolean approve(RequestContext ctx) {
        return steps.stream().allMatch(step -> step.approve(ctx));
    }
}

ApprovalStep workflow = new CompositeApprovalStep()
        .add(new SingleApproverStep("MANAGER"))
        .add(new CompositeApprovalStep()
                .add(new SingleApproverStep("FINANCE"))
                .add(new SingleApproverStep("LEGAL")));
\`\`\`

## Where it shows up
Any rules engine or workflow tool that lets you nest conditions arbitrarily is
built on Composite — Camunda's BPMN gateway/sub-process nesting and Spring
Actuator's composite health indicators (aggregating multiple health checks
into one \`/actuator/health\` response) are real examples. Exception hierarchies
and UI component trees (a \`Container\` holding \`Component\`s, some of which are
themselves \`Container\`s) are the classic textbook cases.

## When to reach for it
Whenever you have tree-shaped data — org charts, category trees, nested
validation rules, UI components — and want callers to be able to say
"do X" once and have it apply uniformly whether they're pointed at a leaf or
an entire subtree.
`
},
{
  slug: "decorator",
  title: "Decorator",
  tagline: "Structural — attach new behavior to an object dynamically, without touching its class.",
  md: `
## Intent
Wrap an object to add responsibilities dynamically, as an alternative to
subclassing. Each decorator implements the same interface as the object it
wraps, and forwards calls to it after (or before) adding its own behavior.

## Java
\`\`\`java
public interface ReportGenerator {
    byte[] generate(ReportRequest req);
}

public class BasicReportGenerator implements ReportGenerator {
    public byte[] generate(ReportRequest req) { /* build raw PDF bytes */ }
}

public abstract class ReportDecorator implements ReportGenerator {
    protected final ReportGenerator wrapped;
    protected ReportDecorator(ReportGenerator wrapped) { this.wrapped = wrapped; }
}

public class WatermarkDecorator extends ReportDecorator {
    public WatermarkDecorator(ReportGenerator wrapped) { super(wrapped); }
    public byte[] generate(ReportRequest req) { return addWatermark(wrapped.generate(req)); }
}

public class EncryptionDecorator extends ReportDecorator {
    public EncryptionDecorator(ReportGenerator wrapped) { super(wrapped); }
    public byte[] generate(ReportRequest req) { return encrypt(wrapped.generate(req)); }
}

ReportGenerator generator = new EncryptionDecorator(new WatermarkDecorator(new BasicReportGenerator()));
\`\`\`

## Where you've already used it
Java I/O is the canonical Decorator: \`new BufferedReader(new InputStreamReader(new
FileInputStream(file)))\` layers buffering and charset decoding onto a raw byte
stream, each layer implementing the same \`Reader\`/\`InputStream\` contract.
Servlet filters (\`OncePerRequestFilter\` chains) are Decorators at the
request/response level — each filter wraps the next and can add logging, auth,
or compression around it.

## Decorator vs. Proxy
Structurally almost identical (both wrap an object behind the same interface),
but the *intent* differs: Decorator **adds behavior**, stacking multiple layers
by design; Proxy **controls access** (lazy-loading, security, remoting) and
usually wraps just once. In practice the line blurs — a caching layer could
reasonably be called either.
`
},
{
  slug: "facade",
  title: "Facade",
  tagline: "Structural — one simple interface in front of a complicated subsystem.",
  md: `
## Intent
Provide a unified, higher-level interface to a set of interfaces in a
subsystem, making the subsystem easier to use.

## Java
\`\`\`java
public class CustomerOnboardingFacade {
    private final SfdcLookupService sfdc;
    private final Auth0ProvisioningService auth0;
    private final SubscriptionService subscriptions;
    private final NotificationService notifications;

    public OnboardingResult onboard(CustomerRequest req) {
        SfdcMatch match = sfdc.lookupOrAssociate(req);
        if (!match.found()) {
            auth0.createShellAccount(req.getEmail());
        }
        subscriptions.createSubscription(req, match);
        notifications.sendWelcomeEmail(req.getEmail());
        return OnboardingResult.success(match);
    }
}
\`\`\`
Callers of \`CustomerOnboardingFacade\` never touch SFDC, Auth0, or the
subscription/notification services directly — that's precisely what a "customer
create with complex profile-ID/email logic and SFDC lookup + Auth0 shell
creation" flow looks like from the outside, and a Facade is the honest name
for the class that owns that orchestration.

## Where it shows up
A Spring \`@Service\` that coordinates 3–4 \`@Repository\`/client calls behind one
method is a Facade in practice, even if nobody calls it that. \`JdbcTemplate\`
itself is a Facade over the verbose raw JDBC API
(\`Connection\`/\`PreparedStatement\`/\`ResultSet\`/exception handling/resource
closing), collapsing a dozen lines of boilerplate into one \`query(...)\` call.

## When to reach for it
Whenever three or more classes need to be called *together, in a specific
order, with specific error handling* to accomplish one business action —
give that sequence its own name and its own class, rather than letting every
caller re-implement the choreography.
`
},
{
  slug: "flyweight",
  title: "Flyweight",
  tagline: "Structural — share fine-grained objects to keep memory footprint low.",
  md: `
## Intent
Use sharing to support large numbers of fine-grained objects efficiently, by
factoring out the state that's identical across many instances (**intrinsic**
state) from the state that varies per use (**extrinsic** state), and sharing
one copy of the intrinsic part.

## Java
\`\`\`java
public class CountryCode {              // intrinsic — immutable, shared
    private final String iso3, name, dialingCode;
}

public class CountryCodeFactory {
    private static final Map<String, CountryCode> CACHE = new ConcurrentHashMap<>();

    public static CountryCode get(String iso3) {
        return CACHE.computeIfAbsent(iso3, CountryCodeFactory::load); // reuse existing instance
    }
}

// Extrinsic state (the phone number itself) is passed in, not stored on the flyweight
public class PhoneNumber {
    private final CountryCode country;  // shared flyweight
    private final String localNumber;   // unique per instance
}
\`\`\`
If you're validating millions of phone numbers, you want exactly ~250
\`CountryCode\` objects in memory total, not one per \`PhoneNumber\`.

## Where it shows up
\`Integer.valueOf(int)\` caches and reuses boxed integers from -128 to 127 for
exactly this reason — it's why \`Integer.valueOf(100) == Integer.valueOf(100)\`
is \`true\` but the same comparison at 200 is \`false\`. Java's \`String\` intern
pool is the same idea applied to string literals. In enterprise code, a
reference-data cache (currency codes, country codes, status-code lookups
loaded once and shared across every request) is a Flyweight even when nobody
names it that.

## When to reach for it
Only when profiling actually shows memory pressure from a very large number of
similar objects — it adds real complexity (splitting state into
intrinsic/extrinsic, and usually a factory to manage the cache), so it's not a
default choice.
`
},
{
  slug: "proxy",
  title: "Proxy",
  tagline: "Structural — a stand-in that controls access to the real object.",
  md: `
## Intent
Provide a surrogate for another object to control access to it — for lazy
loading, access control, remote invocation, logging, or caching, without the
client knowing it isn't talking to the real thing.

## Java
\`\`\`java
public interface ReportService {
    Report generate(String reportId);
}

public class RealReportService implements ReportService {
    public Report generate(String reportId) { /* slow: hits DB + renders PDF */ }
}

public class CachingReportServiceProxy implements ReportService {
    private final RealReportService target;
    private final Map<String, Report> cache = new ConcurrentHashMap<>();

    public Report generate(String reportId) {
        return cache.computeIfAbsent(reportId, target::generate);
    }
}
\`\`\`

## Where you've already used it — every day
This is the single most-used pattern in Spring and you invoke it constantly
without writing a line of proxy code yourself. \`@Transactional\`,
\`@Cacheable\`, \`@Async\`, and \`@Secured\` all work by having Spring wrap your
bean in a **dynamic proxy** (JDK proxy if your bean implements an interface,
CGLIB subclass proxy otherwise) at startup. When you call a
\`@Transactional\` method, you're actually calling the proxy first, which opens
a transaction, delegates to your real method, then commits or rolls back —
your class never sees any of that.

> This is also *why* \`@Transactional\` silently doesn't work when you call a
> transactional method from another method on the **same bean** — that
> self-invocation bypasses the proxy entirely and goes straight to the real
> object.

Spring Data JPA repositories are also proxies: you write an interface, and
Spring generates a runtime proxy implementing it against Hibernate.

## Proxy vs. Decorator vs. Adapter
All three wrap an object behind an interface. Proxy controls *access*
(caching, security, laziness) and is usually transparent to the client;
Decorator *adds behavior* and is meant to be stacked; Adapter *changes the
interface shape* to fit what the client expects. Ask "what's the intent?" —
the code often looks nearly identical.
`
},
{
  slug: "chain-of-responsibility",
  title: "Chain of Responsibility",
  tagline: "Behavioral — pass a request along a chain until someone handles it.",
  md: `
## Intent
Avoid coupling the sender of a request to its receiver by giving more than one
object a chance to handle it. Chain the receiving objects and pass the request
along until one handles it (or the chain ends).

## Java
\`\`\`java
public abstract class ValidationHandler {
    protected ValidationHandler next;
    public ValidationHandler setNext(ValidationHandler next) { this.next = next; return next; }

    public final ValidationResult handle(CustomerRequest req) {
        ValidationResult result = doValidate(req);
        if (!result.isValid() || next == null) return result;
        return next.handle(req);
    }
    protected abstract ValidationResult doValidate(CustomerRequest req);
}

public class EmailFormatHandler extends ValidationHandler {
    protected ValidationResult doValidate(CustomerRequest req) { /* regex check */ }
}
public class DuplicateCustomerHandler extends ValidationHandler {
    protected ValidationResult doValidate(CustomerRequest req) { /* SFDC lookup */ }
}

ValidationHandler chain = new EmailFormatHandler();
chain.setNext(new DuplicateCustomerHandler()).setNext(new SanctionsCheckHandler());
ValidationResult result = chain.handle(incomingRequest);
\`\`\`

## Where you've already used it
The **Servlet Filter chain** (and Spring Security's \`FilterChainProxy\`, made
of a dozen-plus security filters — CSRF, authentication, authorization, each
deciding to handle the request or pass it on) is Chain of Responsibility at
the heart of every Spring Boot web app. Spring's \`HandlerExceptionResolver\`
chain (tried in order until one resolves the exception) and AOP's advice
chain (each \`@Around\` advice calling \`joinPoint.proceed()\` to hand off to the
next) are the same idea.

## When to reach for it
Multi-stage validation pipelines, middleware/interceptor stacks, and approval
workflows where the number and order of handlers should be configurable
without changing the caller are the classic fit. It keeps each handler
single-responsibility and lets you reorder or add stages by changing wiring,
not code.
`
},
{
  slug: "command",
  title: "Command",
  tagline: "Behavioral — turn a request into a standalone object you can queue, log, or undo.",
  md: `
## Intent
Encapsulate a request as an object, letting you parameterize clients with
different requests, queue or log requests, and support undoable operations.

## Java
\`\`\`java
public interface Command {
    void execute();
}

public class CreateSubscriptionCommand implements Command {
    private final SubscriptionService service;
    private final SubscriptionRequest request;

    public void execute() { service.create(request); }
}

public class OutboundEventQueue {
    private final Queue<Command> queue = new ConcurrentLinkedQueue<>();
    public void submit(Command cmd) { queue.add(cmd); }
    public void processAll() { Command cmd; while ((cmd = queue.poll()) != null) cmd.execute(); }
}
\`\`\`
The point is that \`CreateSubscriptionCommand\` is a first-class object: it can be
queued, retried, logged before/after execution, or serialized — none of which
is possible with a bare method call.

## Where it shows up
\`Runnable\` and \`Callable<T>\` **are** the Command pattern built into the JDK —
that's exactly why \`ExecutorService.submit(command)\` reads so naturally: you're
handing a queue an executable request object. Spring's \`TransactionCallback\`,
\`JdbcTemplate\`'s \`RowMapper\`/\`PreparedStatementSetter\` callbacks, and any
message payload that gets deserialized off a Kafka topic and dispatched to a
handler (a very common shape in event-driven microservices) are Commands: the
"do this" instruction travels as data, separate from whoever eventually
executes it.

## When to reach for it
Anywhere you need to decouple *when/where* an action runs from *what* the
action is — job queues, retry logic, audit logging of actions taken, or an
undo/redo stack. If you're just calling a method synchronously and never need
to queue, log, or replay it, a plain method call is simpler.
`
},
{
  slug: "interpreter",
  title: "Interpreter",
  tagline: "Behavioral — represent a grammar and give it a way to evaluate sentences in that language.",
  md: `
## Intent
Given a language, define a representation for its grammar along with an
interpreter that uses the representation to evaluate sentences in that
language. The least commonly reached-for GoF pattern in day-to-day backend
work, but worth recognizing where it's already hiding.

## Java
\`\`\`java
public interface Expression {
    boolean interpret(Map<String, Object> context);
}

// Terminal expression — a leaf of the grammar
public class FieldEquals implements Expression {
    private final String field;
    private final Object value;
    public boolean interpret(Map<String, Object> context) {
        return Objects.equals(context.get(field), value);
    }
}

// Non-terminal expressions — compose other expressions
public class AndExpression implements Expression {
    private final Expression left, right;
    public boolean interpret(Map<String, Object> context) {
        return left.interpret(context) && right.interpret(context);
    }
}

// "status == ACTIVE AND region == US"
Expression rule = new AndExpression(
        new FieldEquals("status", "ACTIVE"),
        new FieldEquals("region", "US"));
boolean matches = rule.interpret(subscriptionAsMap);
\`\`\`
Each class in the grammar (terminal and non-terminal expressions) mirrors a
grammar rule directly — evaluating a sentence means recursively calling
\`interpret()\` down the resulting expression tree, which is itself a
Composite (see that pattern) built specifically to be evaluated rather than
just traversed.

## Where it shows up
Rule engines that let business users define conditions declaratively (a
"when status is ACTIVE and region is US, apply discount" style
configuration, rather than hardcoded \`if\` statements) often compile down to
an Interpreter-shaped expression tree internally. Spring's own **SpEL
(Spring Expression Language)** — used in \`@Value("#{...}")\`,
\`@PreAuthorize("hasRole('ADMIN') and #id == principal.id")\`, and Spring
Security's method-security expressions — is a full Interpreter
implementation: SpEL parses an expression string into an AST, then
interprets that AST against a given evaluation context. Regular expression
engines and simple query-filter DSLs work the same way.

## Why it's rare in typical service code
Interpreter earns its complexity only when you're genuinely building a
**mini-language** with its own grammar that needs to be parsed and
evaluated repeatedly. For a fixed, small set of conditions, a plain
\`Predicate<T>\` chain (Strategy, effectively) is simpler and doesn't require
building a parser. Reach for Interpreter specifically when the rules
themselves need to be **data** — stored, edited by non-developers, or
composed dynamically at runtime — rather than fixed in code.
`
},
{
  slug: "iterator",
  title: "Iterator",
  tagline: "Behavioral — traverse a collection without exposing its internal structure.",
  md: `
## Intent
Provide a way to access the elements of an aggregate object sequentially
without exposing its underlying representation (array, linked list, tree...).

## Java
\`\`\`java
public class PagedResultSet<T> implements Iterable<T> {
    private final Function<Integer, List<T>> pageLoader;

    public Iterator<T> iterator() {
        return new Iterator<>() {
            int page = 0;
            List<T> currentPage = pageLoader.apply(page);
            int index = 0;

            public boolean hasNext() {
                if (index < currentPage.size()) return true;
                currentPage = pageLoader.apply(++page);
                index = 0;
                return !currentPage.isEmpty();
            }
            public T next() { return currentPage.get(index++); }
        };
    }
}

for (Customer c : new PagedResultSet<>(this::fetchCustomersPage)) {
    process(c);
}
\`\`\`

## Where you've already used it
Every \`for (X x : collection)\` loop in Java compiles down to calling
\`.iterator()\` and repeatedly calling \`hasNext()\`/\`next()\` — you use this
pattern constantly, just through language sugar rather than explicit calls.
Spring Data's \`Slice<T>\`/\`Page<T>\` extend the same idea to paginated database
results, and JDBC's \`ResultSet\` is itself an iterator over rows fetched
lazily from the database (a real \`ResultSet\` doesn't hold every row in
memory at once).

## When to reach for it
You rarely hand-write a custom \`Iterator\` in application code — but recognize
it when building anything that streams data lazily from a paginated API,
cursor, or large dataset instead of loading it all into a \`List\` upfront.
`
},
{
  slug: "mediator",
  title: "Mediator",
  tagline: "Behavioral — centralize how a set of objects communicate, instead of a tangled web.",
  md: `
## Intent
Define an object that encapsulates how a set of objects interact. Mediator
promotes loose coupling by keeping objects from referring to each other
explicitly, and lets you vary their interaction independently.

## Java
\`\`\`java
public class OnboardingMediator {
    private final SfdcService sfdc;
    private final Auth0Service auth0;
    private final SubscriptionService subscriptions;
    private final NotificationService notifications;

    public void onSfdcMatchFound(SfdcMatch match, CustomerRequest req) {
        subscriptions.create(req, match);
        notifications.sendWelcome(req.getEmail());
    }

    public void onSfdcMatchNotFound(CustomerRequest req) {
        auth0.createShellAccount(req.getEmail());
        subscriptions.createWithReason(req, "no SFDC match — shell account created");
    }
}
\`\`\`
Without the mediator, \`SfdcService\` would need direct references to
\`Auth0Service\`, \`SubscriptionService\`, *and* \`NotificationService\` — and every
new participant would mean touching every existing one. With it, each service
only knows about the mediator.

## Where it shows up
This is essentially the pattern behind **Camunda/BPMN orchestration
services**: an orchestrating process (an orchestration service pulling from a
source system and driving a compensating saga across several microservices)
is a Mediator — the individual services never call each other directly, they
respond to and are driven by the orchestrator. Spring's
\`ApplicationEventPublisher\` (publish an event, let arbitrary
\`@EventListener\`s react) is a lighter-weight, more decoupled version of the
same idea.

## Mediator vs. Facade
Facade simplifies access to a subsystem in one direction (client → subsystem);
Mediator coordinates **many-to-many** communication between peers that would
otherwise reference each other directly. Orchestration is Mediator;
"one service class that calls three others" is usually just a Facade.
`
},
{
  slug: "memento",
  title: "Memento",
  tagline: "Behavioral — capture and restore an object's internal state without breaking encapsulation.",
  md: `
## Intent
Without violating encapsulation, capture and externalize an object's internal
state so it can be restored later — the basis of undo/redo and checkpoint/
rollback.

## Java
\`\`\`java
public class WorkflowState {                 // originator
    private String status;
    private Map<String, Object> variables;

    public WorkflowMemento save() {
        return new WorkflowMemento(status, new HashMap<>(variables)); // defensive copy
    }
    public void restore(WorkflowMemento m) {
        this.status = m.status();
        this.variables = new HashMap<>(m.variables());
    }
}

public final class WorkflowMemento {         // opaque snapshot
    private final String status;
    private final Map<String, Object> variables;
    WorkflowMemento(String status, Map<String, Object> variables) { /* package-private */ }
}
\`\`\`

## Where it shows up
This is the conceptual model behind **saga compensation**: a compensating
saga pipeline needs to know how to restore prior state (or issue an
equivalent undo action) if a later step fails — which is Memento applied at
the workflow-orchestration level rather than the single-object level. Database
transaction savepoints, Git commits, and a Camunda process-instance history
table are all real-world Mementos: an opaque, restorable snapshot of state at
a point in time, with something else deciding *when* to save or restore it.

## When to reach for it
Use it when you need reliable rollback/undo and want to avoid the originator
object exposing all of its internals just so an external "undo manager" can
poke at them. Keep the memento immutable and give it an interface so narrow
that only the originator itself can actually read the state back out.
`
},
{
  slug: "observer",
  title: "Observer",
  tagline: "Behavioral — one-to-many notification when state changes.",
  md: `
## Intent
Define a one-to-many dependency between objects so that when one object
changes state, all its dependents are notified automatically.

## Java
\`\`\`java
public class SubscriptionCreatedEvent {
    private final String subscriptionId;
    private final String customerId;
}

@Service
public class SubscriptionService {
    private final ApplicationEventPublisher publisher;

    public void create(SubscriptionRequest req) {
        Subscription saved = repository.save(toEntity(req));
        publisher.publishEvent(new SubscriptionCreatedEvent(saved.getId(), req.getCustomerId()));
    }
}

@Component
public class NotificationListener {
    @EventListener
    public void onSubscriptionCreated(SubscriptionCreatedEvent event) {
        notificationService.sendWelcomeEmail(event.getCustomerId());
    }
}

@Component
public class LoggingListener {
    @EventListener  // a second, independent observer of the same event
    public void onSubscriptionCreated(SubscriptionCreatedEvent event) {
        auditLog.record("SUBSCRIPTION_CREATED", event.getSubscriptionId());
    }
}
\`\`\`
\`SubscriptionService\` never references \`NotificationListener\` or
\`LoggingListener\` — new observers can be added with zero changes to the
publisher.

## Where you've already used it
Spring's \`ApplicationEventPublisher\`/\`@EventListener\` machinery *is* the GoF
Observer pattern, built into the framework. At a larger scale, **Kafka
consumer groups subscribing to a topic** are Observer applied across process
and service boundaries — the producer publishes an event without knowing or
caring which services are listening.

## When to reach for it
Whenever "when X happens, do Y, Z, and possibly more things later" describes
your requirement, and Y/Z shouldn't need to know about each other or force X
to be rewritten every time a new reaction is needed. It's the standard way to
keep side effects (notifications, audit logs, cache invalidation) decoupled
from the core write path.
`
},
{
  slug: "state",
  title: "State",
  tagline: "Behavioral — let an object change its behavior when its internal state changes.",
  md: `
## Intent
Allow an object to alter its behavior when its internal state changes,
appearing to change its class. Replaces a sprawling \`if/switch\` on a status
field with one class per state.

## Java
\`\`\`java
public interface SubscriptionState {
    SubscriptionState approve(SubscriptionContext ctx);
    SubscriptionState reject(SubscriptionContext ctx);
}

public class PendingState implements SubscriptionState {
    public SubscriptionState approve(SubscriptionContext ctx) { ctx.grantAccess(); return new ActiveState(); }
    public SubscriptionState reject(SubscriptionContext ctx) { return new RejectedState(); }
}

public class ActiveState implements SubscriptionState {
    public SubscriptionState approve(SubscriptionContext ctx) { return this; } // no-op, already active
    public SubscriptionState reject(SubscriptionContext ctx) { ctx.revokeAccess(); return new RejectedState(); }
}

public class SubscriptionContext {
    private SubscriptionState state = new PendingState();
    public void approve() { state = state.approve(this); }
    public void reject() { state = state.reject(this); }
}
\`\`\`
Compare this to a single class with \`if (status.equals("PENDING")) {...} else if
(status.equals("ACTIVE")) {...}\` scattered across every method — State keeps
each status's rules together and makes illegal transitions a compile-time
non-issue rather than a runtime \`if\`-chain bug.

## Where it shows up
This is exactly the model Camunda/BPMN engines use internally to drive a
process instance through its lifecycle, and it's the natural fit for
**saga steps** — a saga step is "pending → processing → completed" or
"pending → processing → compensating → compensated," and modeling each as a
first-class state (rather than a status string checked with if/else
everywhere) is what keeps a multi-microservice saga pipeline maintainable as
it grows.

## State vs. Strategy
Structurally near-identical (both delegate behavior to an interchangeable
object), but intent differs: State objects **transition themselves** based on
events (the state decides the next state); Strategy objects are typically
chosen once by the client and don't change each other. If your "state" objects
never hand off to one another, you probably have a Strategy, not a State.
`
},
{
  slug: "strategy",
  title: "Strategy",
  tagline: "Behavioral — make an algorithm swappable at runtime.",
  md: `
## Intent
Define a family of algorithms, encapsulate each one, and make them
interchangeable. Strategy lets the algorithm vary independently from the
clients that use it.

## Java
\`\`\`java
public interface DiscountStrategy {
    BigDecimal apply(BigDecimal price);
}

public class NoDiscount implements DiscountStrategy {
    public BigDecimal apply(BigDecimal price) { return price; }
}
public class PercentageDiscount implements DiscountStrategy {
    private final BigDecimal percent;
    public BigDecimal apply(BigDecimal price) { return price.multiply(BigDecimal.ONE.subtract(percent)); }
}

@Service
public class PricingService {
    public BigDecimal price(Order order, DiscountStrategy strategy) {
        return strategy.apply(order.getBasePrice());
    }
}
\`\`\`
Note how naturally this maps onto a **Spring bean map keyed by type** — a very
common real-world variant:
\`\`\`java
@Service
public class ValidationStrategySelector {
    private final Map<String, ValidationStrategy> strategies; // Spring injects all beans, keyed by bean name

    public ValidationResult validate(String customerType, CustomerRequest req) {
        return strategies.getOrDefault(customerType, strategies.get("default")).validate(req);
    }
}
\`\`\`

## Where you've already used it
\`Comparator<T>\` passed to \`List.sort()\`, any \`RowMapper\` passed to
\`JdbcTemplate.query()\`, and Spring Security's pluggable \`PasswordEncoder\` are
all Strategy: an interchangeable algorithm, selected and injected by the
caller rather than hard-coded inside the class that uses it.

## When to reach for it
Whenever a method has a parameter that's secretly "which algorithm to use"
(a boolean flag, an enum switch, a string type-code) — extract that branch
into an interface and let each branch become its own implementation. This is
one of the most directly useful patterns in day-to-day Spring service code.
`
},
{
  slug: "template-method",
  title: "Template Method",
  tagline: "Behavioral — fix the skeleton of an algorithm, let subclasses fill in the steps.",
  md: `
## Intent
Define the skeleton of an algorithm in a method, deferring some steps to
subclasses. Template Method lets subclasses redefine certain steps of an
algorithm without changing its overall structure.

## Java
\`\`\`java
public abstract class InboundMessageProcessor {
    public final void process(Message message) {
        validate(message);
        Object payload = parse(message);
        persist(payload);
        if (shouldNotify(payload)) {
            notify(payload);
        }
    }

    protected void validate(Message message) { /* default: no-op, override if needed */ }
    protected abstract Object parse(Message message);
    protected abstract void persist(Object payload);
    protected boolean shouldNotify(Object payload) { return true; } // hook with sensible default
    protected abstract void notify(Object payload);
}

public class SubscriptionMessageProcessor extends InboundMessageProcessor {
    protected Object parse(Message m) { return objectMapper.readValue(m.getBody(), SubscriptionDto.class); }
    protected void persist(Object payload) { subscriptionRepository.save((SubscriptionDto) payload); }
    protected void notify(Object payload) { notificationService.send((SubscriptionDto) payload); }
}
\`\`\`
Every subclass follows validate → parse → persist → notify in exactly that
order — the *order* is guaranteed by the (final) template method, only the
*steps* vary.

## Where it shows up
Spring's \`JdbcTemplate\`, \`RestTemplate\`, and \`TransactionTemplate\` all follow
this exact shape: the template class owns the fixed skeleton (open resource →
do work → handle exceptions → clean up resource), and you supply just the
"do work" step via a callback. JUnit's \`@BeforeEach\`/test method/\`@AfterEach\`
lifecycle is Template Method enforced by the test runner rather than
inheritance.

## Template Method vs. Strategy
Both let you vary an algorithm's steps, but Template Method uses
**inheritance** (subclass overrides protected hook methods, skeleton lives in
the base class) while Strategy uses **composition** (a whole algorithm object
is injected). Strategy is generally preferred in modern code — it avoids the
rigidity of inheritance and composes better with Spring DI — but you'll still
recognize Template Method wherever a base class has a \`final\` orchestration
method calling abstract "hook" methods.
`
},
{
  slug: "visitor",
  title: "Visitor",
  tagline: "Behavioral — add new operations to a class hierarchy without modifying the classes.",
  md: `
## Intent
Represent an operation to be performed on the elements of an object structure.
Visitor lets you define a new operation without changing the classes of the
elements it operates on — useful when the element hierarchy is stable but the
set of operations keeps growing.

## Java
\`\`\`java
public interface AuditEventVisitor<R> {
    R visit(CustomerCreatedEvent e);
    R visit(SubscriptionApprovedEvent e);
    R visit(NotificationFailedEvent e);
}

public interface AuditEvent {
    <R> R accept(AuditEventVisitor<R> visitor);
}

public class CustomerCreatedEvent implements AuditEvent {
    public <R> R accept(AuditEventVisitor<R> visitor) { return visitor.visit(this); }
}

public class SlackMessageVisitor implements AuditEventVisitor<String> {
    public String visit(CustomerCreatedEvent e) { return "New customer: " + e.getCustomerId(); }
    public String visit(SubscriptionApprovedEvent e) { return "Approved: " + e.getSubscriptionId(); }
    public String visit(NotificationFailedEvent e) { return "Notification failed: " + e.getReason(); }
}
\`\`\`
Adding a brand-new operation (e.g. "render as Slack message") touches zero
existing event classes — just implement a new visitor.

## Where it shows up
Bytecode analysis and AST tooling (javac's own tree visitors, ASM-based
class-file readers, Jackson's \`JsonNode\` visitor-style processing) lean on
Visitor heavily, because the "element" hierarchy (AST node types, JSON node
types) is genuinely stable while the operations performed on it (compile,
lint, format, serialize) keep growing. It's less common in typical
CRUD/microservice code, where entity classes and operations both change
together.

## Visitor's trade-off
Visitor optimizes for "stable data types, growing operations" — the opposite
assumption from normal OO design (which optimizes for stable operations,
growing types). Reach for it specifically when you keep adding new
"do something with every kind of X" operations and don't want to touch each
\`X\` subclass every time; otherwise it adds real ceremony (the double-dispatch
\`accept\`/\`visit\` machinery) for little benefit.
`
}
];
