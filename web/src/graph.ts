import cytoscape from 'cytoscape';
import type { GraphData } from './worker.js';

/** Fixed palette, indexed by sheet position (wraps around). */
export const PALETTE = [
  '#1f2de6',
  '#0e7c6b',
  '#c2730a',
  '#c42b1c',
  '#2a8ab8',
  '#5d6470',
  '#6b7d1a',
  '#8a5a3b',
];

export const sheetColour = (index: number): string => PALETTE[(index < 0 ? 0 : index) % PALETTE.length];

let cy: cytoscape.Core | null = null;

/** Draw the neighbourhood of the clicked cell. Returns the "left out" message, or '' when nothing was cut. */
export function drawGraph(host: HTMLElement, data: GraphData, sheetNames: string[]): string {
  cy?.destroy();
  const nodes: cytoscape.ElementDefinition[] = data.nodes.map((n) => ({
    data: {
      id: n.id,
      label: n.id,
      colour: sheetColour(sheetNames.indexOf(n.sheet)),
      root: n.id === data.root ? 1 : 0,
    },
  }));
  for (const r of data.rangeNodes) {
    nodes.push({ data: { id: r, label: r, range: 1, colour: '#c3c8d1' } });
  }
  const ids = new Set(nodes.map((n) => String(n.data.id)));
  const seen = new Set<string>();
  const edges: cytoscape.ElementDefinition[] = [];
  for (const e of data.edges) {
    const key = `${e.source}\u0000${e.target}`;
    if (seen.has(key) || !ids.has(e.source) || !ids.has(e.target)) continue;
    seen.add(key);
    edges.push({ data: { id: `e${edges.length}`, source: e.source, target: e.target } });
  }
  cy = cytoscape({
    container: host,
    elements: [...nodes, ...edges],
    layout: { name: 'breadthfirst', roots: [data.root], directed: false, spacingFactor: 1.1 },
    style: [
      {
        selector: 'node',
        style: {
          'background-color': 'data(colour)',
          label: 'data(label)',
          'font-size': 9,
          'font-family': 'Geist Mono, ui-monospace, monospace',
          color: '#3d434d',
          'text-valign': 'bottom',
          'text-margin-y': 3,
          width: 16,
          height: 16,
        },
      },
      {
        selector: 'node[range = 1]',
        style: { shape: 'rectangle', width: 10, height: 6, 'font-size': 7, color: '#666' },
      },
      { selector: 'node[root = 1]', style: { 'border-width': 3, 'border-color': '#0b0c0e' } },
      {
        selector: 'edge',
        style: {
          width: 1,
          'line-color': '#aab0bb',
          'target-arrow-color': '#aab0bb',
          'target-arrow-shape': 'triangle',
          'curve-style': 'bezier',
        },
      },
    ],
  });
  return data.leftOut > 0 ? `${data.leftOut} more cells left out (showing the first ${data.nodes.length}).` : '';
}

export function clearGraph(): void {
  cy?.destroy();
  cy = null;
}
