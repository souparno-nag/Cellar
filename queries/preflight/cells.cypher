// name: cells
// title: State of the given cells
// why: Preflight needs the kind, value, formula and shape of each edited or referenced cell, and which ids have no Cell node
// severity: none
// params: ids (list of cell ids)
UNWIND $ids AS id
MATCH (c:Cell {id: id})
RETURN c.id AS cell, c.sheet AS sheet, c.row AS row, c.col AS col, c.kind AS kind, c.vtype AS vtype,
       c.value AS value, c.formula AS formula, c.r1c1 AS r1c1, c.arith AS arith, c.scc AS scc
ORDER BY cell;
