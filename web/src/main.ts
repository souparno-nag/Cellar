import demoUrl from '../../samples/lemonade.xlsx?url';
import './style.css';
import { applyHighlight, renderGrid, type SheetData } from './grid.js';
import type { FromWorker, Hit, ToWorker } from './worker.js';
import type { Finding } from '../../src/core/smells.js';
import { SEVERITY_ORDER } from '../../src/core/smells.js';
import { smellQueryTexts, edgeQueries, smellQueries } from './queries.js';
import { drawGraph, clearGraph } from './graph.js';
import type { Snapshot } from './wasm-runner.js';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const send = (m: ToWorker, transfer: Transferable[] = []): void => worker.postMessage(m, transfer);

const status = $('status');
const drop = $('drop');
const demo = $<HTMLButtonElement>('demo');
const tabs = $('tabs');
const gridHost = $('grid');
const detail = $('detail');

type Mode = 'precedents' | 'dependents' | 'both';
let mode: Mode = 'both';
let selectedId: string | null = null;
let lastPrecedents: Hit[] = [];
let lastDependents: Hit[] = [];
const hitId = (h: Hit): string => `${h.sheet}!${h.a1}`;

let sheets: SheetData[] = [];
let selectedSheet = 0;
let findingIds = new Set<string>();
let stopped = false;
let findings: Finding[] = [];
let smellMeter: Snapshot | null = null;
let hopMeter: Snapshot | null = null;
const smellsList = $('smells-list');
const smellsCypher = $('smells-cypher');
const hopCypher = $('hop-cypher');
const graphHost = $('graph');
const graphNote = $('graph-note');
const graphCypher = $('graph-cypher');
const showCypher = $<HTMLInputElement>('show-cypher');
const smellsCount = $('smells-count');
const fileInput = $<HTMLInputElement>('file');
const smellTitle = new Map(smellQueries.map((q) => [q.name, q.title] as const));

function setStatus(text: string, isError = false): void {
  status.textContent = text;
  status.classList.toggle('error', isError);
}

function drawTabs(): void {
  tabs.replaceChildren();
  sheets.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tab' + (i === selectedSheet ? ' active' : '');
    b.textContent = s.name;
    b.dataset.sheet = s.name;
    const n = shownPrecedents().filter((h) => h.sheet === s.name).length;
    if (n > 0) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = String(n);
      badge.title = `${n} precedent${n === 1 ? '' : 's'} on this sheet`;
      b.appendChild(badge);
    }
    b.onclick = () => {
      selectedSheet = i;
      drawTabs();
      drawGrid();
    };
    tabs.appendChild(b);
  });
}

function drawGrid(): void {
  const s = sheets[selectedSheet];
  if (s) renderGrid(gridHost, s, findingIds);
  paint();
}

const shownPrecedents = (): Hit[] => (mode === 'dependents' ? [] : lastPrecedents);
const shownDependents = (): Hit[] => (mode === 'precedents' ? [] : lastDependents);

function paint(): void {
  applyHighlight(
    gridHost,
    selectedId,
    new Set(shownPrecedents().map(hitId)),
    new Set(shownDependents().map(hitId)),
  );
}

function showDetail(): void {
  if (!selectedId) return;
  const i = selectedId.lastIndexOf('!');
  const sheet = sheets.find((s) => s.name === selectedId!.slice(0, i));
  const cell = sheet?.cells.find((c) => c.a1 === selectedId!.slice(i + 1));
  const formula = cell?.formula != null ? `=${cell.formula}` : '(no formula)';
  const value = cell?.value == null ? '(blank)' : String(cell.value);
  const level = cell?.level == null ? '-' : String(cell.level);
  detail.textContent = `${selectedId}   ${formula}   value ${value}   level ${level}`;
}

function drawSmells(): void {
  smellsList.replaceChildren();
  const sorted = [...findings].sort(
    (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
  );
  smellsCount.textContent = sorted.length === 1 ? '1 finding' : `${sorted.length} findings`;
  if (sorted.length === 0) {
    const none = document.createElement('p');
    none.className = 'empty-note';
    none.textContent = 'No findings. That checks structure only, not whether the numbers are right.';
    smellsList.appendChild(none);
  }
  for (const f of sorted) {
    const row = document.createElement('div');
    row.className = `finding-row sev-${f.severity}`;
    row.dataset.cell = f.cell;
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    const sev = document.createElement('span');
    sev.className = 'sev';
    sev.textContent = f.severity;
    const title = document.createElement('div');
    title.className = 'finding-title';
    title.textContent = smellTitle.get(f.smell) || f.smell;
    title.title = f.smell;
    const cell = document.createElement('div');
    cell.className = 'finding-cell';
    cell.textContent = f.cell;
    const ev = document.createElement('code');
    ev.textContent = JSON.stringify(f.evidence);
    ev.title = ev.textContent;
    row.append(sev, title, cell, ev);
    row.onclick = () => selectFinding(f.cell);
    row.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectFinding(f.cell);
      }
    };
    smellsList.appendChild(row);
  }
  drawCypher();
}
function drawCypher(): void {
  const on = showCypher.checked;
  smellsCypher.hidden = !on || !smellMeter;
  hopCypher.hidden = !on || !hopMeter;
  smellsCypher.replaceChildren();
  hopCypher.replaceChildren();
  if (on && smellMeter) {
    const count = document.createElement('p');
    count.textContent = `${smellMeter.queries} queries, ${smellMeter.ms} ms on Relate WASM`;
    smellsCypher.appendChild(count);
    for (const q of smellQueryTexts) {
      const pre = document.createElement('pre');
      pre.textContent = q.raw;
      pre.title = q.file;
      smellsCypher.appendChild(pre);
    }
  }
  graphCypher.hidden = !on || !hopMeter;
  graphCypher.replaceChildren();
  if (on && hopMeter) {
    const gnote = document.createElement('p');
    gnote.textContent =
      'These traversals run in TypeScript: one hop query per level, repeated until no new cells appear.';
    const gcount = document.createElement('p');
    gcount.textContent = `${hopMeter.queries} queries, ${hopMeter.ms} ms on Relate WASM`;
    graphCypher.append(gnote, gcount);
    const edgeStatements = new Set([edgeQueries.direct.statement, edgeQueries.range.statement]);
    for (const st of hopMeter.statements) {
      if (edgeStatements.has(st)) continue;
      const pre = document.createElement('pre');
      pre.textContent = st;
      graphCypher.appendChild(pre);
    }
    for (const q of [edgeQueries.direct, edgeQueries.range]) {
      const label = document.createElement('p');
      label.textContent = `edges: ${q.file}`;
      const pre = document.createElement('pre');
      pre.textContent = q.raw;
      graphCypher.append(label, pre);
    }
  }
  if (on && hopMeter) {
    const note = document.createElement('p');
    note.textContent =
      'These traversals run in TypeScript: one hop query per level, repeated until no new cells appear.';
    const count = document.createElement('p');
    count.textContent = `${hopMeter.queries} queries, ${hopMeter.ms} ms on Relate WASM`;
    hopCypher.append(note, count);
    for (const st of hopMeter.statements) {
      const pre = document.createElement('pre');
      pre.textContent = st;
      hopCypher.appendChild(pre);
    }
  }
}
showCypher.addEventListener('change', drawCypher);
function selectFinding(id: string): void {
  const i = id.lastIndexOf('!');
  const idx = sheets.findIndex((s) => s.name === id.slice(0, i));
  if (idx >= 0 && idx !== selectedSheet) {
    selectedSheet = idx;
    drawTabs();
    drawGrid();
  }
  select(id);
  gridHost
    .querySelector<HTMLElement>(`td[data-id="${CSS.escape(id)}"]`)
    ?.scrollIntoView({ block: 'center', inline: 'center' });
}
function select(id: string): void {
  selectedId = id;
  smellsList.querySelectorAll<HTMLElement>('.finding-row').forEach((r) => r.classList.toggle('active', r.dataset.cell === id));
  lastPrecedents = [];
  lastDependents = [];
  clearGraph();
  graphNote.textContent = '';
  showDetail();
  paint();
  drawTabs();
  send({ type: 'select', cell: id, mode: 'both' });
}

gridHost.addEventListener('click', (e) => {
  const td = (e.target as HTMLElement).closest<HTMLElement>('td[data-id]');
  if (td?.dataset.id && !stopped) select(td.dataset.id);
});

document.querySelectorAll<HTMLInputElement>('input[name="mode"]').forEach((r) => {
  r.addEventListener('change', () => {
    if (!r.checked) return;
    mode = r.value as Mode;
    drawTabs();
    paint();
  });
});

function loadBytes(bytes: ArrayBuffer, fileName: string): void {
  if (stopped) return;
  setStatus('reading');
  send({ type: 'load', bytes, fileName }, [bytes]);
}

worker.onmessage = (ev: MessageEvent<FromWorker>) => {
  const m = ev.data;
  if (m.type === 'progress') {
    setStatus(m.total > 1 ? `${m.stage} ${m.done} of ${m.total}` : m.stage);
  } else if (m.type === 'loaded') {
    document.body.dataset.state = 'loaded';
    sheets = m.sheets;
    selectedSheet = 0;
    findings = m.findings;
    smellMeter = m.smellMeter;
    hopMeter = null;
    clearGraph();
    graphNote.textContent = '';
    findingIds = new Set(m.findings.map((f) => f.cell));
    selectedId = null;
    lastPrecedents = [];
    lastDependents = [];
    detail.textContent = 'Click a cell to see what feeds it and what it feeds.';
    setStatus(
      `${m.fileName}: ${m.counts.sheets} sheets, ${m.counts.cells} cells, ${m.counts.formulas} formula cells`,
    );
    drawTabs();
    drawGrid();
    drawSmells();
  } else if (m.type === 'selected') {
    if (m.cell !== selectedId) return;
    lastPrecedents = m.precedents;
    lastDependents = m.dependents;
    hopMeter = m.meter;
    graphNote.textContent = drawGraph(
      graphHost,
      m.graph,
      sheets.map((x) => x.name),
    );
    drawCypher();
    drawTabs();
    paint();
  } else if (m.type === 'error') {
    if (m.fatal) {
      stopped = true;
      setStatus('The engine has stopped. Reload the page.', true);
    } else {
      setStatus(m.message, true);
    }
  }
};
worker.onerror = () => {
  stopped = true;
  setStatus('The engine has stopped. Reload the page.', true);
};

demo.onclick = async () => {
  try {
    setStatus('reading');
    const res = await fetch(demoUrl);
    if (!res.ok) throw new Error(`demo workbook not found (${res.status})`);
    loadBytes(await res.arrayBuffer(), 'lemonade.xlsx');
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), true);
  }
};

async function takeFile(file: File): Promise<void> {
  if (!/\.(xlsx|xls)$/i.test(file.name)) {
    setStatus('Choose an .xlsx or .xls file.', true);
    return;
  }
  loadBytes(await file.arrayBuffer(), file.name);
}

// The whole page takes a dropped file, so a second workbook can be dropped onto the grid.
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
document.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) drop.classList.remove('over');
});
document.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const f = e.dataTransfer?.files[0];
  if (f) void takeFile(f);
});
drop.addEventListener('click', () => fileInput.click());
drop.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});
fileInput.addEventListener('change', () => {
  const f = fileInput.files?.[0];
  if (f) void takeFile(f);
  fileInput.value = '';
});
