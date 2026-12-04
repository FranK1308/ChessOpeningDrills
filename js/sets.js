// Practice sets: which lines Lines and Positions practice.
//
// A selection ("active sets") is a list of refs: 'all' | 'white' | 'black' | 'study:<id>' | 'mine:<id>'.
// Several sets make one pool of lines, each line once.
//
// My own sets are stored as a recipe, so they stay current when studies change on Lichess:
//   { id, name, desc, studies: [studyId], sections: [sectionKey], lines: [lineKey] }
// A whole study / whole section is stored as such (new lines added to it join automatically);
// only partly-ticked sections store their single lines.
//
// Screens: #/sets (pick sets) · #/set/new · #/set/<id> (edit one of my sets).

import { groupBySection } from './pgn.js';
import { esc, plural, ICONS, topbar, sideChip } from './ui.js';

const sideOf = (s) => s.chapters[0]?.orientation || 'white';
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const lineKey = (study, chapter) => `${study.id}|${chapter.id}`;
const sectionKey = (study, name) => `${study.id}|§${name ?? ''}`;
const sectionLabel = (name) => name ?? 'Other lines';

/** Studies in display order: White first, then Black, each alphabetical. */
export function orderedStudies(studies) {
  return [
    ...studies.filter((s) => sideOf(s) === 'white').sort(byName),
    ...studies.filter((s) => sideOf(s) === 'black').sort(byName),
  ];
}

/** Every practisable line: { key, studyId, section, side }. */
function allLines(studies) {
  return studies.flatMap((s) => groupBySection(s.chapters).flatMap((g) =>
    g.chapters.map((c) => ({ key: lineKey(s, c), studyId: s.id, section: sectionKey(s, g.name), side: sideOf(s) }))));
}

function linesOf(ref, lines, mySets) {
  if (ref === 'all') return lines;
  if (ref === 'white' || ref === 'black') return lines.filter((l) => l.side === ref);
  if (ref.startsWith('study:')) return lines.filter((l) => l.studyId === ref.slice(6));
  if (ref.startsWith('mine:')) {
    const set = mySets.find((s) => s.id === ref.slice(5));
    if (!set) return [];
    return lines.filter((l) => set.studies.includes(l.studyId) || set.sections.includes(l.section) || set.lines.includes(l.key));
  }
  return [];
}

/** The pool of line keys for a selection (each line once). */
export function pool(refs, studies, mySets) {
  const lines = allLines(studies);
  return new Set(refs.flatMap((r) => linesOf(r, lines, mySets).map((l) => l.key)));
}

export function refName(ref, studies, mySets) {
  if (ref === 'all') return 'All Studies';
  if (ref === 'white') return 'All White';
  if (ref === 'black') return 'All Black';
  if (ref.startsWith('study:')) return studies.find((s) => s.id === ref.slice(6))?.name || 'Removed study';
  if (ref.startsWith('mine:')) return mySets.find((s) => s.id === ref.slice(5))?.name || 'Deleted set';
  return ref;
}

/**
 * "All White + Dutch quickies", and the size of the pool.
 * My sets with "Core" in the name are grouped: when every Core set of one side is picked (and
 * there are several), they show as "White Core" / "Black Core"; every Core set picked → "All Cores".
 */
export function summary(refs, studies, mySets) {
  const lines = allLines(studies);
  const cores = mySets.filter((s) => /\bcore\b/i.test(s.name)).map((s) => {
    const sides = new Set(linesOf(`mine:${s.id}`, lines, mySets).map((l) => l.side));
    return { ref: `mine:${s.id}`, side: sides.size === 1 ? [...sides][0] : null };
  });
  // A picked set that lies completely inside another picked set isn't mentioned
  // (All + All Cores → "All"). Two sets with the same lines: keep the built-in / earlier one.
  const keys = new Map(refs.map((r) => [r, new Set(linesOf(r, lines, mySets).map((l) => l.key))]));
  const rank = (r) => (r.startsWith('mine:') ? 2 : r.startsWith('study:') ? 1 : 0);
  const covered = (r) => refs.some((o) => {
    if (o === r) return false;
    const a = keys.get(r), b = keys.get(o);
    if (![...a].every((k) => b.has(k))) return false;
    if (a.size < b.size) return true;
    return rank(o) < rank(r) || (rank(o) === rank(r) && refs.indexOf(o) < refs.indexOf(r));
  });
  const all = refs;
  refs = refs.filter((r) => !covered(r));
  const picked = new Set(all);
  const groups = [];
  const group = (label, list) => {
    if (list.length > 1 && list.every((c) => picked.has(c.ref))) groups.push({ label, refs: new Set(list.map((c) => c.ref)) });
  };
  group('All Cores', cores);
  if (!groups.length) {
    group('White Core', cores.filter((c) => c.side === 'white'));
    group('Black Core', cores.filter((c) => c.side === 'black'));
  }
  const names = [];
  for (const r of refs) {
    const g = groups.find((x) => x.refs.has(r));
    if (!g) names.push(refName(r, studies, mySets));
    else if (!names.includes(g.label)) names.push(g.label);
  }
  return { label: names.join(' + ') || 'Nothing picked', count: pool(all, studies, mySets).size };
}

/** Drop refs that point at things that no longer exist. */
export function cleanRefs(refs, studies, mySets) {
  return refs.filter((r) => {
    if (r.startsWith('study:')) return studies.some((s) => s.id === r.slice(6));
    if (r.startsWith('mine:')) return mySets.some((s) => s.id === r.slice(5));
    return true;
  });
}

// --- Practice sets screen ---------------------------------------------------------

let pickDraft = null; // Set of refs while the screen is open
let editDraft = null; // the set being edited

/** Forget unsaved changes (called when leaving the sets screens). */
export function resetDrafts({ keepPick = false } = {}) {
  if (!keepPick) pickDraft = null;
  editDraft = null;
}

/**
 * ctx: { studies, mySets, active, saveActive(refs) }
 */
export function renderSets(root, ctx) {
  const { studies, mySets } = ctx;
  if (!pickDraft) pickDraft = new Set(ctx.active);
  const lines = allLines(studies);
  const count = (ref) => linesOf(ref, lines, mySets).length;

  const row = (ref, name, desc, editHref) => {
    const on = pickDraft.has(ref);
    // My sets: most of the bubble ticks the set, the arrow on the right opens it for editing.
    if (editHref) return `
      <div class="card set-mine${on ? ' on' : ''}">
        <button class="set-toggle" role="checkbox" aria-checked="${on}" data-ref="${esc(ref)}">
          <span class="check">${ICONS.check}</span>
          <span class="grow">
            <span class="title">${esc(name)}</span>
            ${desc ? `<span class="sub" style="display:block">${esc(desc)}</span>` : ''}
          </span>
          <span class="count">${plural(count(ref), 'line')}</span>
        </button>
        <a class="set-edit" href="${editHref}" aria-label="Edit ${esc(name)}">${ICONS.chevron}</a>
      </div>`;
    return `
      <div class="set-row">
        <button class="card set-pick" role="checkbox" aria-checked="${on}" data-ref="${esc(ref)}">
          <span class="check">${ICONS.check}</span>
          <span class="grow">
            <span class="title">${esc(name)}</span>
            ${desc ? `<span class="sub" style="display:block">${esc(desc)}</span>` : ''}
          </span>
          <span class="count">${plural(count(ref), 'line')}</span>
        </button>
        ${editHref ? `<a class="icon-btn set-edit" href="${editHref}" aria-label="Edit ${esc(name)}">${ICONS.pencil}</a>` : ''}
      </div>`;
  };

  const draw = () => {
    const n = pool([...pickDraft], studies, mySets).size;
    root.innerHTML = `
      ${topbar({ title: 'Practice sets', back: '#/' })}
      <main class="content has-footer">
        <h2 class="section-title">My sets</h2>
        <div class="list">
          ${mySets.map((s) => row(`mine:${s.id}`, s.name, s.desc, `#/set/${encodeURIComponent(s.id)}`)).join('')}
          <a class="btn dashed" href="#/set/new">${ICONS.plus} New set</a>
        </div>
        <h2 class="section-title">Built in</h2>
        <div class="list">
          ${row('all', 'All Studies', 'Studies from both colours')}
          ${row('white', 'All White', 'Studies you play as White')}
          ${row('black', 'All Black', 'Studies you play as Black')}
        </div>
        <h2 class="section-title">By study</h2>
        <div class="list">
          ${orderedStudies(studies).map((s) => row(`study:${s.id}`, s.name, '')).join('')}
        </div>
      </main>
      <div class="footer"><div class="inner">
        <button class="btn primary block" id="saveSel" ${pickDraft.size ? '' : 'disabled'}>
          ${pickDraft.size ? `Save selection · ${plural(n, 'line')}` : 'Pick at least one set'}
        </button>
      </div></div>`;
  };

  draw();
  root.onclick = (e) => {
    const pick = e.target.closest('.set-pick, .set-toggle');
    if (pick) {
      const ref = pick.dataset.ref;
      pickDraft.has(ref) ? pickDraft.delete(ref) : pickDraft.add(ref);
      const y = window.scrollY;
      draw();
      window.scrollTo(0, y);
      return;
    }
    if (e.target.closest('#saveSel') && pickDraft.size) {
      ctx.saveActive([...pickDraft]);
      pickDraft = null;
      location.hash = '#/';
      return;
    }
    // Back discards the unsaved selection (asks first if something changed).
    const back = e.target.closest('.topbar a[aria-label="Back"]');
    if (back && !sameSet(pickDraft, new Set(ctx.active)) && !confirm('Discard your changes to the selection?')) e.preventDefault();
  };
}

const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

// --- Edit set screen -------------------------------------------------------------

/**
 * ctx: { studies, mySets, saveMySets(list), removeActiveRef(ref) }
 * id: 'new' or the id of one of my sets.
 */
export function renderSetEditor(root, ctx, id) {
  const { studies, mySets } = ctx;
  const existing = id === 'new' ? null : mySets.find((s) => s.id === id);
  if (id !== 'new' && !existing) { location.hash = '#/sets'; return; }

  const tree = orderedStudies(studies).map((s) => ({
    study: s,
    sections: groupBySection(s.chapters).filter((g) => g.chapters.length)
      .map((g) => ({ key: sectionKey(s, g.name), name: sectionLabel(g.name), lines: g.chapters.map((c) => ({ key: lineKey(s, c), name: c.singleLineSection ? c.section : c.name })) })),
  }));

  if (!editDraft || editDraft.id !== id) {
    const picked = new Set();
    if (existing) {
      const ref = `mine:${existing.id}`;
      for (const l of linesOf(ref, allLines(studies), mySets)) picked.add(l.key);
    }
    editDraft = { id, name: existing?.name || '', desc: existing?.desc || '', picked, open: new Set() };
    editDraft.start = JSON.stringify([editDraft.name, editDraft.desc, [...picked].sort()]);
  }
  const d = editDraft;
  const dirty = () => JSON.stringify([d.name, d.desc, [...d.picked].sort()]) !== d.start;

  const stateOf = (keys) => {
    const n = keys.filter((k) => d.picked.has(k)).length;
    return n === 0 ? 'none' : n === keys.length ? 'all' : 'some';
  };
  const tick = (kind, key, state, label) => `
    <button class="tick ${state}" role="checkbox" aria-checked="${state === 'all' ? 'true' : state === 'some' ? 'mixed' : 'false'}"
      aria-label="${esc(label)}" data-act="tick" data-kind="${kind}" data-key="${esc(key)}">
      ${state === 'all' ? ICONS.check : state === 'some' ? ICONS.dash : ''}
    </button>`;

  const drawTree = () => tree.map((t, ti) => {
    const keys = t.sections.flatMap((s) => s.lines.map((l) => l.key));
    if (!keys.length) return '';
    const secStates = t.sections.map((s) => stateOf(s.lines.map((l) => l.key)));
    const named = t.sections.some((s) => s.name !== sectionLabel(null));
    const sub = secStates.includes('some') || !named
      ? `${keys.filter((k) => d.picked.has(k)).length} of ${plural(keys.length, 'line')}`
      : `${secStates.filter((x) => x === 'all').length} of ${plural(t.sections.length, 'section')}`;
    const open = d.open.has(t.study.id);
    let html = `
      <div class="tree-row level0${ti ? ' divided' : ''}">
        ${tick('study', t.study.id, stateOf(keys), t.study.name)}
        <button class="tree-open" data-act="open" data-key="${esc(t.study.id)}" aria-expanded="${open}">
          <span class="grow"><span class="tree-name">${esc(t.study.name)}</span><span class="tree-sub">${sub}</span></span>
          ${sideChip(sideOf(t.study))}
          <span class="tree-chev${open ? ' open' : ''}">${ICONS.chevron}</span>
        </button>
      </div>`;
    if (!open) return html;
    for (const s of t.sections) {
      const sk = s.lines.map((l) => l.key);
      const sOpen = d.open.has(s.key);
      html += `
        <div class="tree-row level1">
          ${tick('section', s.key, stateOf(sk), s.name)}
          <button class="tree-open" data-act="open" data-key="${esc(s.key)}" aria-expanded="${sOpen}">
            <span class="grow"><span class="tree-name">${esc(s.name)}</span>
              <span class="tree-sub">${sk.filter((k) => d.picked.has(k)).length} of ${plural(sk.length, 'line')}</span></span>
            <span class="tree-chev${sOpen ? ' open' : ''}">${ICONS.chevron}</span>
          </button>
        </div>`;
      if (!sOpen) continue;
      for (const l of s.lines) {
        html += `
          <div class="tree-row level2">
            ${tick('line', l.key, d.picked.has(l.key) ? 'all' : 'none', l.name)}
            <button class="tree-open" data-act="tick" data-kind="line" data-key="${esc(l.key)}">
              <span class="grow"><span class="tree-name">${esc(l.name)}</span></span>
            </button>
          </div>`;
      }
    }
    return html;
  }).join('');

  const drawFooter = () => {
    const btn = root.querySelector('#saveSet');
    btn.disabled = !d.picked.size;
    btn.textContent = d.picked.size ? 'Save set' : 'Pick at least one line';
  };

  root.innerHTML = `
    ${topbar({ title: existing ? 'Edit set' : 'New set', back: '#/sets' })}
    <main class="content has-footer">
      <label class="field-label" for="setName">Name</label>
      <input class="field" id="setName" type="text" maxlength="40" placeholder="e.g. Dutch quickies" value="${esc(d.name)}">
      <label class="field-label" for="setDesc">Description</label>
      <textarea class="field" id="setDesc" rows="3" maxlength="140" placeholder="What is this set for?">${esc(d.desc)}</textarea>
      <h2 class="section-title">What's in it</h2>
      ${tree.length ? `<div class="tree" id="tree">${drawTree()}</div>` : '<div class="empty"><p style="margin:0">Import some studies first.</p></div>'}
      ${existing ? '<button class="btn block danger" id="deleteSet" style="margin-top:24px">Delete this set</button>' : ''}
    </main>
    <div class="footer"><div class="inner"><button class="btn primary block" id="saveSet"></button></div></div>`;
  drawFooter();

  const lineKeysFor = (kind, key) => {
    if (kind === 'line') return [key];
    if (kind === 'section') return tree.flatMap((t) => t.sections).find((s) => s.key === key).lines.map((l) => l.key);
    const t = tree.find((x) => x.study.id === key);
    return t.sections.flatMap((s) => s.lines.map((l) => l.key));
  };

  root.querySelector('#setName').oninput = (e) => { d.name = e.target.value; };
  root.querySelector('#setDesc').oninput = (e) => { d.desc = e.target.value; };

  root.onclick = (e) => {
    const el = e.target.closest('[data-act]');
    if (el?.dataset.act === 'tick') {
      const keys = lineKeysFor(el.dataset.kind, el.dataset.key);
      const all = keys.every((k) => d.picked.has(k));
      for (const k of keys) all ? d.picked.delete(k) : d.picked.add(k);
    } else if (el?.dataset.act === 'open') {
      const k = el.dataset.key;
      d.open.has(k) ? d.open.delete(k) : d.open.add(k);
    }
    if (el) {
      root.querySelector('#tree').innerHTML = drawTree();
      drawFooter();
      return;
    }
    if (e.target.closest('#saveSet') && d.picked.size) {
      const recipe = toRecipe(tree, d.picked);
      const set = { id: existing?.id || newId(), name: d.name.trim() || 'My set', desc: d.desc.trim(), ...recipe };
      const list = existing ? mySets.map((s) => (s.id === set.id ? set : s)) : [...mySets, set];
      editDraft = null;
      ctx.saveMySets(list);
      location.hash = '#/sets';
      return;
    }
    if (e.target.closest('#deleteSet')) {
      if (!confirm(`Delete "${existing.name}"? This can't be undone.`)) return;
      editDraft = null;
      ctx.saveMySets(mySets.filter((s) => s.id !== existing.id));
      ctx.removeActiveRef(`mine:${existing.id}`);
      pickDraft?.delete(`mine:${existing.id}`);
      location.hash = '#/sets';
      return;
    }
    // Back discards unsaved changes (asks first if something changed).
    const back = e.target.closest('.topbar a[aria-label="Back"]');
    if (back) {
      if (dirty() && !confirm('Discard your changes to this set?')) { e.preventDefault(); return; }
      editDraft = null;
    }
  };
}

/** Store whole studies / whole sections as such, single lines only where a section is partly picked. */
function toRecipe(tree, picked) {
  const recipe = { studies: [], sections: [], lines: [] };
  for (const t of tree) {
    const keys = t.sections.flatMap((s) => s.lines.map((l) => l.key));
    if (keys.length && keys.every((k) => picked.has(k))) { recipe.studies.push(t.study.id); continue; }
    for (const s of t.sections) {
      const sk = s.lines.map((l) => l.key);
      if (sk.every((k) => picked.has(k))) recipe.sections.push(s.key);
      else recipe.lines.push(...sk.filter((k) => picked.has(k)));
    }
  }
  return recipe;
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
