// name: trace
// title: Every precedent of a cell, nearest first
// why: Shows the chain of inputs and formulas behind a value, with row and column labels, so a reader can see why the cell has its value
// severity: none
// params: $id (string, the cell id such as P&L!C5)
MATCH p = ANY SHORTEST (c:Cell {id: $id})-[:READS|COVERS]->+(x:Cell)
OPTIONAL MATCH (x)-[:LABELLED_BY {axis: 'row'}]->(rl:Cell)
OPTIONAL MATCH (x)-[:LABELLED_BY {axis: 'col'}]->(cl:Cell)
RETURN x.id AS cell, x.kind AS kind, x.formula AS formula, x.value AS value,
       size([n IN nodes(p) WHERE n:Cell]) - 1 AS steps, rl.text AS row_label, cl.text AS col_label
ORDER BY steps, cell;
