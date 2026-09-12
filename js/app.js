/* ============================================================
   Java Backend Field Notes — app.js
   Renders content from window.CONTENT.* into a docs-style SPA.
   No build step required — plain script tags + hash routing,
   so this works as-is on GitHub Pages.
   ============================================================ */

(function () {
  "use strict";

  // ---- Section registry -------------------------------------------------
  // Each key must match a window.CONTENT.<key> array populated by the
  // js/content/*.js files. Add a new file + entry here to extend the site.
  const SECTION_META = [
    { key: "patterns",     title: "Java Design Patterns",   color: "#4fb0a5", blurb: "The 23 GoF patterns, in Java, with the Spring classes that already use them." },
    { key: "collections",  title: "Java Collections",        color: "#8fbf5f", blurb: "List, Set, Map, and Queue implementations — internals, trade-offs, and when to use which." },
    { key: "spring",       title: "Spring Boot",             color: "#6aa9ff", blurb: "Core framework mechanics: DI, MVC, data, security, reactive, ops." },
    { key: "microservices",title: "Microservice Patterns",   color: "#d9a441", blurb: "The patterns that hold a distributed system together in production." },
    { key: "kafka",        title: "Apache Kafka",            color: "#d97a6a", blurb: "Brokers, partitions, delivery guarantees, and Spring Kafka in practice." },
    { key: "systemdesign", title: "System Design Case Studies", color: "#b98cd6", blurb: "Worked examples: requirements → estimation → design → trade-offs." },
  ];

  const STORAGE_KEY = "jbfn_read_v1";

  function getSections() {
    return SECTION_META.map(meta => ({
      ...meta,
      items: (window.CONTENT && window.CONTENT[meta.key]) || []
    }));
  }

  function allItemsFlat() {
    const out = [];
    getSections().forEach(sec => {
      sec.items.forEach(item => out.push({ ...item, sectionKey: sec.key, sectionTitle: sec.title, color: sec.color }));
    });
    return out;
  }

  function getReadSet() {
    try { return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]")); }
    catch (e) { return new Set(); }
  }
  function saveReadSet(set) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...set])); } catch (e) {}
  }
  function toggleRead(id) {
    const set = getReadSet();
    if (set.has(id)) set.delete(id); else set.add(id);
    saveReadSet(set);
    updateProgress();
  }

  function updateProgress() {
    const total = allItemsFlat().length;
    const read = getReadSet().size;
    const fill = document.getElementById("progressFill");
    const label = document.getElementById("progressLabel");
    if (fill) fill.style.width = total ? Math.round((read / total) * 100) + "%" : "0%";
    if (label) label.textContent = `${read} / ${total}`;
  }

  // ---- Sidebar ------------------------------------------------------------
  function itemId(sectionKey, slug) { return sectionKey + "/" + slug; }

  function buildNav(filterText) {
    const nav = document.getElementById("nav");
    nav.innerHTML = "";
    const readSet = getReadSet();
    const q = (filterText || "").trim().toLowerCase();

    getSections().forEach((sec, i) => {
      const items = q
        ? sec.items.filter(it => (it.title + " " + (it.tagline||"")).toLowerCase().includes(q))
        : sec.items;
      if (q && items.length === 0) return;

      const wrap = document.createElement("div");
      wrap.className = "nav-section" + (q || i === 0 ? " open" : "");

      const head = document.createElement("button");
      head.className = "nav-section-head";
      head.innerHTML = `
        <span class="chev">▸</span>
        <span class="tab-dot" style="background:${sec.color}"></span>
        <span>${sec.title}</span>
        <span class="count">${sec.items.length}</span>
      `;
      head.addEventListener("click", () => wrap.classList.toggle("open"));
      wrap.appendChild(head);

      const list = document.createElement("ul");
      list.className = "nav-list";
      items.forEach((it, idx) => {
        const id = itemId(sec.key, it.slug);
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = "#/" + id;
        a.dataset.id = id;
        if (readSet.has(id)) a.classList.add("read");
        a.innerHTML = `<span class="idx">${String(idx + 1).padStart(2, "0")}</span><span>${it.title}</span>`;
        li.appendChild(a);
        list.appendChild(li);
      });
      wrap.appendChild(list);
      nav.appendChild(wrap);
    });

    highlightActiveLink();
  }

  function highlightActiveLink() {
    const current = location.hash.replace(/^#\/?/, "");
    document.querySelectorAll(".nav-list a").forEach(a => {
      const isActive = a.dataset.id === current;
      a.classList.toggle("active", isActive);
      if (isActive) {
        // The bug this fixes: without this, only the first section ever
        // auto-opens, so navigating (via a card, pager, or browser
        // back/forward) into any other section leaves the sidebar looking
        // frozen even though the main content did update.
        const section = a.closest(".nav-section");
        if (section) section.classList.add("open");
        requestAnimationFrame(() => a.scrollIntoView({ block: "nearest" }));
      }
    });
  }

  // ---- Rendering ------------------------------------------------------------
  function renderHome() {
    const main = document.getElementById("main");
    const sections = getSections();
    const total = allItemsFlat().length;
    document.title = "Java Backend Field Notes";
    main.innerHTML = `
      <div class="home-hero">
        <span class="stamp">Daily reading — start anywhere, finish everywhere</span>
        <h1>A working reference for Java backend engineering.</h1>
        <p>${total} entries covering Java design patterns, Spring Boot internals, microservice
        patterns, Apache Kafka, and worked system-design case studies — written for daily,
        five-minutes-at-a-time reading rather than a cover-to-cover textbook. Pick a section
        from the left, or jump in below.</p>
      </div>
      <div class="home-grid">
        ${sections.map(sec => `
          <a class="home-card" href="#/${sec.key}/${sec.items[0] ? sec.items[0].slug : ""}">
            <div class="n" style="color:${sec.color}">${String(sec.items.length).padStart(2,"0")} entries</div>
            <h3>${sec.title}</h3>
            <p>${sec.blurb}</p>
          </a>
        `).join("")}
      </div>
      <p class="home-footer">
        Written and maintained by
        <a href="https://niteshrawal.is-a.dev/" target="_blank" rel="noopener noreferrer">Nitesh Rawal</a>.
      </p>
    `;
  }

  function findItem(sectionKey, slug) {
    const sections = getSections();
    const secIndex = sections.findIndex(s => s.key === sectionKey);
    if (secIndex === -1) return null;
    const sec = sections[secIndex];
    const idx = sec.items.findIndex(it => it.slug === slug);
    if (idx === -1) return null;
    return { sections, sec, secIndex, item: sec.items[idx], idx };
  }

  // Prev/next that rolls across section boundaries, so paging through the
  // last pattern lands on the first Spring Boot topic, etc. — matches how
  // someone actually reads this daily rather than stopping at every
  // section edge.
  function adjacentEntry(sections, secIndex, sec, idx, direction) {
    if (direction === -1) {
      if (idx > 0) return { key: sec.key, ...sec.items[idx - 1] };
      const prevSec = sections[secIndex - 1];
      if (prevSec && prevSec.items.length) {
        const last = prevSec.items[prevSec.items.length - 1];
        return { key: prevSec.key, sectionTitle: prevSec.title, crossSection: true, ...last };
      }
      return null;
    } else {
      if (idx < sec.items.length - 1) return { key: sec.key, ...sec.items[idx + 1] };
      const nextSec = sections[secIndex + 1];
      if (nextSec && nextSec.items.length) {
        const first = nextSec.items[0];
        return { key: nextSec.key, sectionTitle: nextSec.title, crossSection: true, ...first };
      }
      return null;
    }
  }

  function renderEntry(sectionKey, slug) {
    const found = findItem(sectionKey, slug);
    const main = document.getElementById("main");
    if (!found) {
      main.innerHTML = `<div class="empty">Note not found. Pick something from the sidebar.</div>`;
      return;
    }
    const { sections, sec, secIndex, item, idx } = found;
    const id = itemId(sectionKey, slug);
    const isRead = getReadSet().has(id);
    const html = marked.parse(item.md || "");

    document.title = `${item.title} · Java Backend Field Notes`;

    const prev = adjacentEntry(sections, secIndex, sec, idx, -1);
    const next = adjacentEntry(sections, secIndex, sec, idx, 1);

    main.innerHTML = `
      <div class="crumb">${sec.title} <span>/</span> ${String(idx + 1).padStart(2, "0")} of ${sec.items.length}</div>
      <div class="entry-head">
        <div>
          <h1>${item.title}</h1>
          ${item.tagline ? `<p class="tagline">${item.tagline}</p>` : ""}
        </div>
        <button class="mark-read ${isRead ? "on" : ""}" id="markReadBtn">${isRead ? "✓ Read" : "Mark read"}</button>
      </div>
      <article class="content">${html}</article>
      <div class="pager">
        ${prev ? `<a class="prev" href="#/${prev.key}/${prev.slug}"><span class="lbl">← ${prev.crossSection ? "prev · " + prev.sectionTitle : "previous"}</span>${prev.title}</a>` : `<span></span>`}
        ${next ? `<a class="next" href="#/${next.key}/${next.slug}"><span class="lbl">${next.crossSection ? "next · " + next.sectionTitle : "next"} →</span>${next.title}</a>` : `<span></span>`}
      </div>
    `;

    document.getElementById("markReadBtn").addEventListener("click", () => {
      toggleRead(id);
      renderEntry(sectionKey, slug);
      buildNav(document.getElementById("searchInput").value);
    });

    if (window.hljs) {
      main.querySelectorAll("pre code").forEach(block => hljs.highlightElement(block));
    }
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }

  // ---- Router ------------------------------------------------------------
  function route() {
    const hash = location.hash.replace(/^#\/?/, "");
    if (!hash) { renderHome(); highlightActiveLink(); return; }
    const [sectionKey, ...rest] = hash.split("/");
    const slug = rest.join("/");
    if (!slug) { renderHome(); highlightActiveLink(); return; }
    renderEntry(sectionKey, slug);
    highlightActiveLink();
    closeMobileSidebar();
  }

  // ---- Wiring ------------------------------------------------------------
  window.addEventListener("hashchange", route);

  document.addEventListener("DOMContentLoaded", () => {
    if (window.hljs) {
      hljs.configure({ languages: ["java", "yaml", "json", "bash"] });
    }
    if (window.marked) {
      marked.setOptions({ breaks: false, gfm: true });
    }
    buildNav("");
    updateProgress();
    route();

    document.getElementById("searchInput").addEventListener("input", (e) => {
      buildNav(e.target.value);
    });

    document.getElementById("menuToggle").addEventListener("click", () => {
      document.getElementById("sidebar").classList.toggle("open");
      document.getElementById("backdrop").classList.toggle("show");
    });

    // Tap outside the open sidebar (mobile) to dismiss it — there was
    // previously no way to close it except the toggle button itself.
    document.getElementById("backdrop").addEventListener("click", closeMobileSidebar);

    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement.id !== "searchInput") {
        e.preventDefault();
        document.getElementById("searchInput").focus();
      }
      if (e.key === "Escape") {
        closeMobileSidebar();
      }
    });
  });

  function closeMobileSidebar() {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("backdrop").classList.remove("show");
  }
})();
