// name: repeated-constant
// title: Same literal typed into several formulas
// why: A constant used by 3 or more formula cells should live in one input cell. USES_CONST is one edge per cell and constant, so the count is formula cells, not occurrences. The finding sits on the first cell in text order; the evidence lists at most 10.
// severity: medium
// params: none
MATCH (k:Const)<-[:USES_CONST]-(c:Cell {kind: 'formula'})
WITH k, c ORDER BY c.id
WITH k, collect(c.id) AS cells
WHERE size(cells) >= 3
RETURN 'repeated-constant' AS smell, cells[0] AS cell, 'medium' AS severity,
       {value: k.value, used_in: size(cells), cells: cells[0..10]} AS evidence;
