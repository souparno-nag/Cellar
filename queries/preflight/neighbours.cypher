// name: neighbours
// title: Directly adjacent cells of a frontier
// why: Run checks compare a cell with the cells directly above, below, left and right of it (gap 0)
// severity: none
// params: frontier (list of cell ids), dirs (list of up, down, left, right)
UNWIND $frontier AS id
MATCH (a:Cell {id: id})-[:DOWN {gap: 0}]->(b:Cell)
WHERE 'down' IN $dirs
RETURN 'down' AS dir, a.id AS from, b.id AS cell, b.kind AS kind, b.r1c1 AS r1c1, b.formula AS formula
UNION ALL
UNWIND $frontier AS id
MATCH (b:Cell)-[:DOWN {gap: 0}]->(a:Cell {id: id})
WHERE 'up' IN $dirs
RETURN 'up' AS dir, a.id AS from, b.id AS cell, b.kind AS kind, b.r1c1 AS r1c1, b.formula AS formula
UNION ALL
UNWIND $frontier AS id
MATCH (a:Cell {id: id})-[:RIGHT {gap: 0}]->(b:Cell)
WHERE 'right' IN $dirs
RETURN 'right' AS dir, a.id AS from, b.id AS cell, b.kind AS kind, b.r1c1 AS r1c1, b.formula AS formula
UNION ALL
UNWIND $frontier AS id
MATCH (b:Cell)-[:RIGHT {gap: 0}]->(a:Cell {id: id})
WHERE 'left' IN $dirs
RETURN 'left' AS dir, a.id AS from, b.id AS cell, b.kind AS kind, b.r1c1 AS r1c1, b.formula AS formula;
