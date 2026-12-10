// name: circular-reference
// title: Cells that depend on each other in a loop
// why: A cell that reads itself, directly or through other cells, has no stable value. The importer gives every cell in such a loop the same scc value; one finding is reported per loop, on the smallest id in text order.
// severity: high
// params: none
MATCH (c:Cell) WHERE c.scc IS NOT NULL
WITH c ORDER BY c.id
WITH c.scc AS cycle, collect(c.id) AS cells
RETURN 'circular-reference' AS smell, cells[0] AS cell, 'high' AS severity, {cells: cells} AS evidence;
