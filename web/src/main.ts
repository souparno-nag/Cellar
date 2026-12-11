import demoUrl from '../../samples/lemonade.xlsx?url';
import './style.css';
import { applyHighlight, renderGrid, type SheetData } from './grid.js';
import type { FromWorker, Hit, ToWorker } from './worker.js';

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
  detail.textContent = `${selectedId}  formula: ${formula}  value: ${value}  level: ${level}`;
}

function select(id: string): void {
  selectedId = id;
  lastPrecedents = [];
  lastDependents = [];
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
    sheets = m.sheets;
    selectedSheet = 0;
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
  } else if (m.type === 'selected') {
    if (m.cell !== selectedId) return;
    lastPrecedents = m.precedents;
    lastDependents = m.dependents;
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

drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const f = e.dataTransfer?.files[0];
  if (f) void takeFile(f);
});
