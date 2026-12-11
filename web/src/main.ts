import demoUrl from '../../samples/lemonade.xlsx?url';
import './style.css';
import { renderGrid, type SheetData } from './grid.js';
import type { FromWorker, ToWorker } from './worker.js';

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
}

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
    setStatus(
      `${m.fileName}: ${m.counts.sheets} sheets, ${m.counts.cells} cells, ${m.counts.formulas} formula cells`,
    );
    drawTabs();
    drawGrid();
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
