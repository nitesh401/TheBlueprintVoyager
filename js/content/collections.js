window.CONTENT = window.CONTENT || {};
window.CONTENT.collections = [
{
  slug: "collections-framework-overview",
  title: "The Collections Framework: Interfaces & Hierarchy",
  tagline: "Collection vs Map, and why almost everything you use implements one of a handful of interfaces.",
  md: `
## The core interfaces
Java's Collections Framework is a small set of interfaces with many
interchangeable implementations — code against the interface
(\`List<Customer>\`, not \`ArrayList<Customer>\`) so the implementation can
change without touching call sites.

\`\`\`
                 Iterable
                     │
                Collection
          ┌──────────┼──────────┐
        List        Set        Queue
          │           │           │
   ArrayList,    HashSet,     LinkedList,
   LinkedList    TreeSet,     ArrayDeque,
                 LinkedHashSet PriorityQueue

  Map  (not a Collection — key/value pairs, no "add", no iteration
        contract in the same sense)
   │
HashMap, TreeMap, LinkedHashMap, ConcurrentHashMap
\`\`\`

- **\`Collection\`** — the root interface for anything that holds a group of
  elements: \`add\`, \`remove\`, \`size\`, \`iterator()\`.
- **\`List\`** — ordered, index-accessible, allows duplicates.
- **\`Set\`** — no duplicates (uniqueness decided by \`equals\`/\`hashCode\`).
- **\`Queue\`/\`Deque\`** — ordered for processing (FIFO, LIFO, priority).
- **\`Map\`** — deliberately outside the \`Collection\` hierarchy, since its
  fundamental operation is key lookup, not element iteration.

## Why the interface/implementation split matters
\`\`\`java
List<Customer> customers = new ArrayList<>();   // easy to swap for LinkedList later
Map<String, Customer> byId = new HashMap<>();   // easy to swap for a sorted TreeMap later
\`\`\`
A method that accepts \`List<Customer>\` works whether the caller passes an
\`ArrayList\`, a \`LinkedList\`, or (via \`Collections.unmodifiableList\`) a
read-only wrapper. This is the same interface-segregation idea Spring Data
repositories lean on — you depend on the abstraction, not the concrete class.

## Mutability and immutability
\`\`\`java
List<String> mutable   = new ArrayList<>(List.of("A", "B"));
List<String> immutable = List.of("A", "B");           // throws UnsupportedOperationException on add()
List<String> readOnlyView = Collections.unmodifiableList(mutable); // view — mutable underneath still changes it
\`\`\`
\`List.of\`/\`Set.of\`/\`Map.of\` (Java 9+) return genuinely immutable
collections — useful for constants and defensive return values so callers
can't mutate your internal state by accident.
`
},
{
  slug: "collections-list-implementations",
  title: "List: ArrayList vs. LinkedList",
  tagline: "Two very different internal structures behind the same interface — and why one is almost always the default.",
  md: `
## ArrayList — backed by a resizable array
\`\`\`java
List<Order> orders = new ArrayList<>();
orders.add(order);          // amortized O(1) — occasional array copy on resize
orders.get(500);            // O(1) — direct index into the backing array
orders.remove(0);           // O(n) — every element after index 0 shifts left
\`\`\`
- Random access (\`get(index)\`) is O(1) because it's a direct array offset.
- Growth: when the backing array fills, a new array (typically 1.5x the
  size) is allocated and the old contents copied — occasional O(n) cost,
  amortized to O(1) per \`add\`.
- Insertion/removal in the middle is O(n) because every subsequent element
  has to shift.

## LinkedList — a doubly-linked list
\`\`\`java
List<Order> orders = new LinkedList<>();
orders.add(order);                 // O(1) — just relinks pointers at the tail
((LinkedList<Order>) orders).addFirst(order); // O(1) — relinks at the head
orders.get(500);                   // O(n) — must walk the list from an end
\`\`\`
- Insertion/removal at the **ends** (or via an \`Iterator\`/\`ListIterator\`,
  which already holds a pointer) is O(1).
- Random access is O(n) — there's no array to index into, only pointers to
  follow.
- Also implements \`Deque\`, so it doubles as a stack or queue
  (\`push\`/\`pop\`/\`offer\`/\`poll\`).

## Which one, in practice
| Need | Use |
|---|---|
| Iterate, index-access, general-purpose storage | \`ArrayList\` (default choice) |
| Frequent insert/remove at the head or tail, or use as a stack/queue | \`LinkedList\` or \`ArrayDeque\` |
| Frequent insert/remove in the *middle* by index | Neither is great — reconsider the data structure |

In practice \`ArrayList\` wins the vast majority of the time: cache locality
(a contiguous array) makes it faster than \`LinkedList\` even for many
insert/remove workloads people expect \`LinkedList\` to win at, because
pointer-chasing through scattered heap objects is slow on real hardware.
Reach for \`LinkedList\` only when you specifically need cheap operations at
both ends, and even then \`ArrayDeque\` is usually the better pick (see below).
`
},
{
  slug: "collections-set-implementations",
  title: "Set: HashSet, LinkedHashSet, TreeSet",
  tagline: "Uniqueness is only as good as your equals()/hashCode() — and each Set trades off order differently.",
  md: `
## HashSet — no ordering guarantee, fastest general-purpose Set
\`\`\`java
Set<String> skus = new HashSet<>();
skus.add("SKU-1029");
skus.add("SKU-1029");     // no-op — already present, decided via equals()/hashCode()
skus.contains("SKU-1029"); // O(1) average
\`\`\`
Backed internally by a \`HashMap<E, Object>\` (elements stored as keys against
a dummy value) — so its performance characteristics mirror \`HashMap\`'s
exactly (see the next note).

## The equals()/hashCode() contract
\`\`\`java
public class Sku {
    private final String code;

    @Override
    public boolean equals(Object o) {
        if (!(o instanceof Sku other)) return false;
        return code.equals(other.code);
    }
    @Override
    public int hashCode() { return code.hashCode(); }
}
\`\`\`
Every hash-based collection (\`HashSet\`, \`HashMap\`, \`HashMap\`'s key set,
\`ConcurrentHashMap\`) depends on this contract: **equal objects must produce
equal hash codes.** Override one, override both — a class with a custom
\`equals()\` but the default (identity-based) \`hashCode()\` silently breaks
\`Set\` uniqueness: two "equal" objects will happily both live in a
\`HashSet\` because they hash to different buckets. Lombok's \`@EqualsAndHashCode\`
(or a record, which generates both automatically) sidesteps this entirely.

## LinkedHashSet — insertion order, same O(1) lookups
\`\`\`java
Set<String> skus = new LinkedHashSet<>();  // iterates in the order elements were added
\`\`\`
A \`HashSet\` with an extra doubly-linked list threading through the entries
to preserve insertion order — small memory/perf overhead over plain
\`HashSet\`, in exchange for predictable iteration order (useful for things
like "recently viewed" lists or reproducible test output).

## TreeSet — sorted order, backed by a red-black tree
\`\`\`java
Set<String> skus = new TreeSet<>();           // natural ordering (Comparable)
Set<Order> orders = new TreeSet<>(Comparator.comparing(Order::getTotal));
\`\`\`
- \`add\`/\`remove\`/\`contains\` are O(log n), not O(1) — the cost of keeping
  elements sorted.
- Requires elements to be \`Comparable\`, or a \`Comparator\` supplied at
  construction — **not** \`equals()\`; \`TreeSet\` uniqueness is decided by
  \`compareTo() == 0\`, which can surprise you if it disagrees with \`equals()\`.
`
},
{
  slug: "collections-map-implementations",
  title: "Map: HashMap Internals, LinkedHashMap, TreeMap, ConcurrentHashMap",
  tagline: "Buckets, treeification, and the four Maps you'll actually reach for.",
  md: `
## HashMap — buckets, hashing, and collisions
\`\`\`java
Map<String, Order> ordersById = new HashMap<>();
ordersById.put("O-1029", order);   // hashCode() picks a bucket, equals() finds/replaces within it
ordersById.get("O-1029");          // O(1) average
\`\`\`
Internally, a \`HashMap\` is an array of **buckets**. A key's \`hashCode()\`
(after Java re-hashes it to spread bits better) picks a bucket index;
multiple keys can land in the same bucket (a **collision**), in which case
that bucket holds a small linked list of entries, searched with
\`equals()\`. Since Java 8, a bucket that grows past a threshold (8 entries)
is **treeified** into a small red-black tree, capping worst-case lookup at
O(log n) instead of O(n) even under pathological hash collisions.

Resizing: when the map's load factor (default 0.75 — i.e. 75% full)
is exceeded, the bucket array doubles and every entry is rehashed into the
new layout — an O(n) operation, amortized like \`ArrayList\`'s resize.

## LinkedHashMap — predictable iteration, plus an LRU trick
\`\`\`java
// access-order mode + removeEldestEntry = a working LRU cache in a few lines
Map<String, Order> lru = new LinkedHashMap<>(16, 0.75f, true) {
    protected boolean removeEldestEntry(Map.Entry<String, Order> eldest) {
        return size() > 100;   // evict the least-recently-used entry past 100
    }
};
\`\`\`
With \`accessOrder = true\`, every \`get\` moves an entry to the "most recently
used" end of the internal linked list — combined with overriding
\`removeEldestEntry\`, this is the standard way to build a bounded in-memory
LRU cache without a third-party library.

## TreeMap — sorted by key, navigable
\`\`\`java
NavigableMap<LocalDate, Order> byDate = new TreeMap<>();
byDate.floorEntry(someDate);   // largest key <= someDate
byDate.ceilingEntry(someDate); // smallest key >= someDate
\`\`\`
O(log n) operations (red-black tree, same underlying structure as
\`TreeSet\`), but gains range queries (\`headMap\`, \`tailMap\`, \`subMap\`) and
nearest-neighbor lookups that a hash-based map simply can't offer.

## ConcurrentHashMap — thread-safe without a global lock
\`\`\`java
Map<String, Order> shared = new ConcurrentHashMap<>();
shared.computeIfAbsent("O-1029", id -> loadOrder(id));  // atomic — no read-then-write race
\`\`\`
Unlike a \`synchronized\` wrapper around a \`HashMap\` (\`Collections.synchronizedMap\`,
which locks the *entire* map on every operation), \`ConcurrentHashMap\` locks
at a much finer granularity internally, so unrelated keys can be read/written
concurrently by different threads. \`computeIfAbsent\`/\`merge\`/\`compute\` give you
atomic read-modify-write without hand-rolled synchronization — reach for
these over "check \`containsKey\`, then \`put\`" (which races under concurrent access).
`
},
{
  slug: "collections-comparable-comparator",
  title: "Ordering: Comparable vs. Comparator",
  tagline: "One natural order baked into the class, versus as many external orderings as you need.",
  md: `
## Comparable — a class's one natural ordering
\`\`\`java
public class Order implements Comparable<Order> {
    private BigDecimal total;

    @Override
    public int compareTo(Order other) {
        return this.total.compareTo(other.total);
    }
}
\`\`\`
- Implemented **on** the class itself — there can only be one \`compareTo\`,
  so it should be whatever ordering makes sense as the "default" (id,
  natural key, creation date — whatever is least surprising).
- Required by \`TreeSet\`/\`TreeMap\` when no \`Comparator\` is supplied, and by
  \`Collections.sort(list)\` with no second argument.

## Comparator — as many external orderings as you want
\`\`\`java
Comparator<Order> byTotalDesc = Comparator.comparing(Order::getTotal).reversed();
Comparator<Order> byCustomerThenDate = Comparator
        .comparing(Order::getCustomerId)
        .thenComparing(Order::getCreatedDate);

orders.sort(byTotalDesc);
List<Order> sorted = orders.stream().sorted(byCustomerThenDate).toList();
\`\`\`
- Doesn't touch the class being compared — you can define as many
  \`Comparator\`s as you have use cases (by total, by date, by status
  priority, …), including ones the class's author never anticipated.
- The \`Comparator.comparing(...).thenComparing(...)\` chain reads close to
  plain English and avoids hand-written multi-field \`compareTo\` logic that's
  easy to get subtly wrong.

## Which one, in practice
Give a domain class a sensible \`Comparable\` if it has one obvious natural
order (an invoice number, a timestamp). Use \`Comparator\` for everything
situational — a UI's "sort by" dropdown, a report that needs a different
order than the entity's natural one, or sorting a class you don't own and
can't add \`Comparable\` to.
`
},
{
  slug: "collections-iteration-and-streams",
  title: "Fail-Fast Iterators, Queues/Deques, and the Streams Bridge",
  tagline: "Why you get a ConcurrentModificationException, when to reach for ArrayDeque, and how Collections meets the Streams API.",
  md: `
## Fail-fast iteration
\`\`\`java
for (Order o : orders) {
    if (o.isCancelled()) {
        orders.remove(o);   // throws ConcurrentModificationException
    }
}
\`\`\`
Standard collection iterators track a **modCount** and throw
\`ConcurrentModificationException\` the moment they detect the underlying
collection changed mid-iteration (even from the same thread) — a
best-effort safety check, not a concurrency guarantee. The fix is to
mutate through the iterator itself, or filter functionally:
\`\`\`java
orders.removeIf(Order::isCancelled);                      // safe, and reads better
Iterator<Order> it = orders.iterator();
while (it.hasNext()) { if (it.next().isCancelled()) it.remove(); } // also safe
\`\`\`
\`CopyOnWriteArrayList\`/\`ConcurrentHashMap\`, by contrast, are **fail-safe** —
iteration proceeds over a stable snapshot (or a lock-free view) instead of
throwing, at the cost of iteration not necessarily reflecting the very
latest writes.

## ArrayDeque — the modern stack/queue
\`\`\`java
Deque<Order> stack = new ArrayDeque<>();
stack.push(order); stack.pop();          // stack (LIFO)

Deque<Order> queue = new ArrayDeque<>();
queue.offer(order); queue.poll();        // queue (FIFO)
\`\`\`
Backed by a resizable circular array — faster than \`LinkedList\` for stack
and queue use cases (better cache locality, no per-element pointer
overhead), and the JDK docs themselves recommend it over both \`Stack\`
(a legacy, synchronized class) and \`LinkedList\` for these purposes.

## PriorityQueue — always poll the smallest (or highest-priority) element
\`\`\`java
Queue<Order> byUrgency = new PriorityQueue<>(Comparator.comparing(Order::getDueDate));
byUrgency.offer(order);
Order next = byUrgency.poll();   // the earliest due date, not insertion order
\`\`\`
A binary heap under the hood — \`offer\`/\`poll\` are O(log n), and \`peek\` is
O(1). Iteration order is **not** sorted order — only repeated \`poll()\`
returns elements in priority order.

## Bridging to Streams
\`\`\`java
List<String> ids = orders.stream()
        .filter(o -> !o.isCancelled())
        .map(Order::getId)
        .sorted()
        .toList();                          // Java 16+; collect(Collectors.toList()) before that

Map<String, List<Order>> byCustomer = orders.stream()
        .collect(Collectors.groupingBy(Order::getCustomerId));
\`\`\`
Every \`Collection\` exposes \`.stream()\`, so filtering/mapping/grouping reads
as a pipeline instead of manual loops with mutable accumulator variables —
though for a simple loop with no transformation, a plain \`for\` loop is
often more readable and just as fast; reach for streams when the pipeline
itself (filter → map → collect) is the clearest description of the intent.
`
},
];
