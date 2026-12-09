// name: impact
// title: Every dependent of one or more cells, nearest first
// why: Shows what changes if any of the given cells changes, and which dependents are outputs that nothing else reads
// severity: none
// params: $ids (list of strings, the cell ids such as P&L!C5)
UNWIND $ids AS id
MATCH p = ANY SHORTEST (c:Cell {id: id})<-[:READS|COVERS]-+(d:Cell)
WITH d, min(size([n IN nodes(p) WHERE n:Cell]) - 1) AS steps
RETURN d.id AS cell, d.formula AS formula, steps,
       NOT EXISTS { (d)<-[:READS|COVERS]-() } AS is_output
ORDER BY steps, cell;
