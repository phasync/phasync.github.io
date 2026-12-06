// phasync.dev design kit behaviours: progressive enhancement and small custom elements. No dependencies.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement;
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- Theme and section. <html data-theme> is optional (the OS preference applies without it).
const savedTheme = store.get('theme');
if (savedTheme) root.dataset.theme = savedTheme;
const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
function syncControls() {
  $$('[data-set-theme]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.setTheme === 'dark') === isDark()));
  $$('[data-set-section]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.setSection === root.dataset.section));
  $$('.switcher a[data-p]').forEach((a) => (a.dataset.p === root.dataset.section ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  // The top-bar ribbon follows the section: it reads the two accent tokens
  const cs = getComputedStyle(root);
  $$('phasync-ribbon[data-follow]').forEach((r) => {
    r.setAttribute('color-from', cs.getPropertyValue('--accent').trim());
    r.setAttribute('color-to', cs.getPropertyValue('--accent-2').trim());
  });
}
export function setSection(name) { root.dataset.section = name; syncControls(); }
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-set-theme],[data-theme-toggle],[data-set-section],[data-toggle]');
  if (!t) return;
  if (t.dataset.setTheme || 'themeToggle' in t.dataset) {
    root.dataset.theme = t.dataset.setTheme || (isDark() ? 'light' : 'dark');
    store.set('theme', root.dataset.theme);
    syncControls();
  } else if (t.dataset.setSection) setSection(t.dataset.setSection);
  else if (t.dataset.toggle === '#sidebar') setDrawer(!$('#sidebar').hasAttribute('data-open'), t);
  else { // [data-toggle="#id"]: open or close the target (mobile menu)
    const target = $(t.dataset.toggle), open = !target.hasAttribute('data-open');
    target.toggleAttribute('data-open', open);
    t.setAttribute('aria-expanded', open);
  }
});
customElements.whenDefined('phasync-ribbon').then(syncControls);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncControls);
syncControls();

// ---- Copy buttons on every .code block
$$('.code').forEach((c) => {
  const b = Object.assign(document.createElement('button'), { className: 'copy', type: 'button', textContent: 'Copy' });
  b.setAttribute('aria-label', 'Copy code');
  b.onclick = async () => {
    try { await navigator.clipboard.writeText($('pre', c).innerText.replace(/\n$/, '')); b.textContent = 'Copied'; } catch { b.textContent = 'Press Ctrl+C'; }
    setTimeout(() => (b.textContent = 'Copy'), 1500);
  };
  c.append(b);
});

// ---- <tab-set>: tablist roles and arrow keys. Without JS every panel simply shows.
customElements.define('tab-set', class extends HTMLElement {
  connectedCallback() {
    const tabs = $$('[role=tab]', this), panels = $$('[role=tabpanel]', this);
    const pick = (i, focus) => tabs.forEach((t, j) => {
      t.setAttribute('aria-selected', i === j); t.tabIndex = i === j ? 0 : -1; panels[j].hidden = i !== j;
      if (i === j && focus) t.focus();
    });
    tabs.forEach((t, i) => {
      t.onclick = () => pick(i);
      t.onkeydown = (e) => {
        const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (n !== undefined) { e.preventDefault(); pick((n + tabs.length) % tabs.length, true); }
      };
    });
    pick(0);
  }
});

// ---- <term-play>: the authored text plays when scrolled into view. Lines starting with "$ " are typed.
// A line may begin with "{class} " (dim, green, red, accent) to colour an output line.
customElements.define('term-play', class extends HTMLElement {
  connectedCallback() {
    this.script = this.textContent.replace(/^\n|\s+$/g, '').split('\n').map((l) => l.replace(/^ {0,8}/, ''));
    const title = this.getAttribute('title') || 'terminal';
    this.removeAttribute('title');
    this.innerHTML = `<div class="bar"><i></i><i></i><i></i><b></b><button type="button">Replay</button></div><pre aria-label="Terminal session" role="img"></pre>`;
    $('b', this).textContent = title;
    this.pre = $('pre', this);
    $('button', this).onclick = () => this.play();
    this.pre.setAttribute('aria-label', this.script.join('\n'));
    if (reduced || !('IntersectionObserver' in window)) return this.render(Infinity);
    this.render(0);
    new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { o.disconnect(); this.play(); } }, { threshold: 0.4 }).observe(this);
  }
  line(l) {
    const m = l.match(/^\{(dim|green|red|accent)\} (.*)$/);
    return m ? `<span class="${m[1]}">${esc(m[2])}</span>` : esc(l);
  }
  render(n) { // draw the first n lines in full, used for the final state
    this.pre.innerHTML = this.script.slice(0, n).map((l) => l.startsWith('$ ') ? `<span class="p">$ </span>${esc(l.slice(2))}` : this.line(l)).join('\n');
  }
  async play() {
    const run = (this.run = (this.run || 0) + 1), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    if (reduced) return this.render(Infinity);
    let out = '';
    const draw = (cur) => { this.pre.innerHTML = out + (cur ?? '') + '<span class="caret"></span>'; };
    for (const l of this.script) {
      if (l.startsWith('$ ')) {
        let typed = '';
        for (const ch of l.slice(2)) {
          typed += ch; draw(`<span class="p">$ </span>${esc(typed)}`);
          await wait(28 + Math.random() * 45); if (run !== this.run) return;
        }
        out += `<span class="p">$ </span>${esc(typed)}\n`; draw(); await wait(350);
      } else { out += this.line(l) + '\n'; draw(); await wait(l.startsWith('{dim}') ? 60 : 180 + Math.random() * 220); }
      if (run !== this.run) return;
    }
    this.pre.innerHTML = out.replace(/\n$/, '') + '<span class="caret"></span>';
  }
});

// ---- <search-dialog>: opened by [data-search], "/" or Ctrl/Cmd+K. Index: JSON [{n,d,u,s}] from a
// <script type="application/json"> child, or from the src attribute (the docs' search.json format, plus s = section).
customElements.define('search-dialog', class extends HTMLElement {
  async connectedCallback() {
    const data = $('script[type="application/json"]', this);
    this.index = data ? JSON.parse(data.textContent) : await fetch(this.getAttribute('src')).then((r) => r.json());
    const sections = ['phasync', 'Swerve', 'Tether', 'Mini', 'Doctor'].filter((s) => this.index.some((i) => i.s.toLowerCase() === s.toLowerCase()));
    this.innerHTML = `<dialog aria-label="Search"><input type="search" placeholder="Search the docs" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="sr-list" aria-label="Search">
      <div class="chips"><button class="chip" type="button" aria-pressed="true" data-s="">All</button>${sections.map((s) => `<button class="chip" type="button" aria-pressed="false" data-s="${s}">${s}</button>`).join('')}</div>
      <ul id="sr-list" role="listbox"></ul><footer><span><kbd>&uarr;</kbd> <kbd>&darr;</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></footer></dialog>`;
    this.dlg = $('dialog', this); this.input = $('input', this); this.list = $('ul', this); this.sel = 0; this.section = '';
    this.input.oninput = () => { this.sel = 0; this.show(); };
    $('.chips', this).onclick = (e) => {
      const c = e.target.closest('.chip'); if (!c) return;
      this.section = c.dataset.s; $$('.chip', this).forEach((x) => x.setAttribute('aria-pressed', x === c)); this.sel = 0; this.show(); this.input.focus();
    };
    this.dlg.onkeydown = (e) => {
      const links = $$('a', this.list), step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step && links.length) { e.preventDefault(); this.sel = (this.sel + step + links.length) % links.length; this.mark(); }
      else if (e.key === 'Enter' && links[this.sel]) { e.preventDefault(); links[this.sel].click(); }
    };
    this.dlg.onclick = (e) => { if (e.target === this.dlg) this.dlg.close(); };
    this.list.onclick = () => this.dlg.close();
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      if ((e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); this.open(); }
    });
    document.addEventListener('click', (e) => { if (e.target.closest('[data-search]')) this.open(); });
  }
  open() { this.dlg.showModal(); this.input.select(); this.show(); }
  show() {
    const q = this.input.value.trim().toLowerCase();
    const hits = this.index.filter((i) => !this.section || i.s === this.section).map((i) => {
      const n = i.n.toLowerCase(), score = !q ? 5 : n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : i.d.toLowerCase().includes(q) ? 4 : 9;
      return [score, i];
    }).filter((h) => h[0] < 9).sort((a, b) => a[0] - b[0]).slice(0, 8);
    const mark = (t) => { const i = q ? t.toLowerCase().indexOf(q) : -1; return i < 0 ? esc(t) : `${esc(t.slice(0, i))}<mark>${esc(t.slice(i, i + q.length))}</mark>${esc(t.slice(i + q.length))}`; };
    this.list.innerHTML = hits.length ? hits.map(([, i]) => `<li role="presentation"><a role="option" href="${i.u}"><strong>${mark(i.n)}</strong> <small>${i.s}</small><small>${mark(i.d)}</small></a></li>`).join('') : '<li class="empty">No results</li>';
    this.mark();
  }
  mark() { $$('a', this.list).forEach((a, i) => { a.setAttribute('aria-selected', i === this.sel); if (i === this.sel) { this.input.setAttribute('aria-activedescendant', a.id = 'sr-' + i); a.scrollIntoView({ block: 'nearest' }); } }); }
});

// ---- Docs sidebar: plain links, so this only fades the scroll edges, centres the current item and runs the phone drawer
const sb = $('.sidebar'), body = $('.side-body');
let opener = null;
function setDrawer(open, btn) {
  if (btn) opener = btn;
  sb.toggleAttribute('data-open', open); root.classList.toggle('drawer-open', open);
  $$('[data-toggle="#sidebar"]').forEach((b) => b.setAttribute('aria-expanded', open));
  if (open) { sb.setAttribute('role', 'dialog'); sb.setAttribute('aria-modal', 'true'); (sb.querySelector('[aria-current]') || sb.querySelector('a'))?.focus({ preventScroll: true }); }
  else { sb.removeAttribute('role'); sb.removeAttribute('aria-modal'); opener?.focus(); }
}
if (sb && body) {
  const cur = $('[aria-current="page"]', sb) || $('.anc', sb);
  const fades = () => { // soft fade only on an edge that has more to scroll
    const { scrollTop: t, scrollHeight: h, clientHeight: c } = body;
    body.style.setProperty('--ft', t > 2 ? '1.5rem' : '0px'); body.style.setProperty('--fb', t + c < h - 2 ? '1.5rem' : '0px');
  };
  const place = () => { // centre the current item (scrolls the sidebar only, never the page)
    const r = cur?.getBoundingClientRect(), br = body.getBoundingClientRect();
    if (r && (r.top < br.top || r.bottom > br.bottom)) body.scrollTop += r.top - br.top - (body.clientHeight - cur.offsetHeight) / 2;
    fades();
  };
  body.addEventListener('scroll', fades, { passive: true });
  place(); document.fonts?.ready.then(place); addEventListener('resize', fades);
  document.addEventListener('click', (e) => { if (e.target.matches('.scrim')) setDrawer(false); });
  sb.addEventListener('click', (e) => { if (sb.hasAttribute('data-open') && e.target.closest('a')) setDrawer(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sb.hasAttribute('data-open')) setDrawer(false); });
  document.addEventListener('focusin', (e) => { // Tab (or Shift+Tab) that leaves the open drawer wraps round to its other end
    if (!sb.hasAttribute('data-open') || sb.contains(e.target)) return;
    const f = $$('a', sb).filter((x) => x.offsetParent);
    (e.relatedTarget && e.relatedTarget === f[0] ? f.at(-1) : f[0]).focus({ preventScroll: true });
  });
  matchMedia('(min-width: 761px)').addEventListener('change', (e) => e.matches && sb.hasAttribute('data-open') && setDrawer(false));
}
// ---- Index filter ([data-filter] input + .listing sections): narrows as you type, highlights, counts, Esc clears. Without JS the list is plain.
const lf = $('[data-filter]');
if (lf) {
  const input = $('input', lf), count = $('.count', lf), rows = $$('.listing li'), secs = $$('[data-letter]'), total = rows.filter((li) => !li.classList.contains('m')).length;
  const mark = (t, q) => { const n = t.textContent, k = q ? n.toLowerCase().indexOf(q) : -1; t.innerHTML = k < 0 ? esc(n) : `${esc(n.slice(0, k))}<mark>${esc(n.slice(k, k + q.length))}</mark>${esc(n.slice(k + q.length))}`; };
  const run = () => {
    const q = input.value.trim().toLowerCase(); let n = 0;
    rows.forEach((li) => { const t = $('.t', li), hit = !q || (t.textContent + ' ' + $('.topic', li)?.textContent).toLowerCase().includes(q); mark(t, q && t.textContent.toLowerCase().includes(q) ? q : ''); li.hidden = !hit || (!q && li.classList.contains('m')); n += !li.hidden; });
    secs.forEach((s) => (s.hidden = !$$('li', s).some((li) => !li.hidden)));
    count.textContent = q ? n + (n === 1 ? ' match' : ' matches') : total + ' symbols';
  };
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; run(); } });
}
// ---- "On this page": the last heading above the reading line is current (the browser does the smooth scrolling)
const rail = $$('.rail a[href^="#"]');
if (rail.length) {
  const heads = rail.map((a) => $(a.hash)).filter(Boolean);
  const spy = () => {
    const line = innerHeight * 0.25, atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    const h = atEnd ? heads.at(-1) : heads.filter((x) => x.getBoundingClientRect().top <= line).at(-1) || heads[0];
    rail.forEach((a) => (a.hash === '#' + h.id ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current')));
  };
  let busy; addEventListener('scroll', () => busy ||= requestAnimationFrame(() => { busy = 0; spy(); }), { passive: true }); spy();
}
