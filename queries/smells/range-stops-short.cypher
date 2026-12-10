// name: range-stops-short
// title: Aggregate range stops before the end of its data
// why: A single-column range of 3 or more rows is followed directly (below) or preceded directly (above) by a number of the same kind that the formula does not read and no other formula claims as the start or end of a Sibling_Block. Reinhart-Rogoff averaged rows 30-44 of a block that ran to row 49. Known limit: the range must end (or start) on a populated cell, so a range whose last row is blank is not checked.
// severity: high
// params: none
MATCH (f:Cell {kind: 'formula'})-[:READS]->(r:Range)
WHERE r.c0 = r.c1 AND r.rows >= 3
MATCH (r)-[:COVERS]->(last:Cell)-[:DOWN {gap: 0}]->(nxt:Cell)
WHERE last.row = r.r1 AND nxt.vtype = 'n' AND nxt.kind = last.kind AND nxt.id <> f.id
  AND NOT EXISTS { (f)-[:READS]->(:Range)-[:COVERS]->(nxt) }
  AND NOT EXISTS { (:Cell)-[:READS]->(s:Range)-[:COVERS]->(nxt) WHERE s.c0 = r.c0 AND s.c1 = r.c1 AND s.r0 = nxt.row }
RETURN 'range-stops-short' AS smell, f.id AS cell, 'high' AS severity,
       {range: r.id, first_left_out: nxt.id, direction: 'below'} AS evidence
UNION ALL
MATCH (f:Cell {kind: 'formula'})-[:READS]->(r:Range)
WHERE r.c0 = r.c1 AND r.rows >= 3
MATCH (r)-[:COVERS]->(first:Cell)<-[:DOWN {gap: 0}]-(prv:Cell)
WHERE first.row = r.r0 AND prv.vtype = 'n' AND prv.kind = first.kind AND prv.id <> f.id
  AND NOT EXISTS { (f)-[:READS]->(:Range)-[:COVERS]->(prv) }
  AND NOT EXISTS { (:Cell)-[:READS]->(s:Range)-[:COVERS]->(prv) WHERE s.c0 = r.c0 AND s.c1 = r.c1 AND s.r1 = prv.row }
RETURN 'range-stops-short' AS smell, f.id AS cell, 'high' AS severity,
       {range: r.id, first_left_out: prv.id, direction: 'above'} AS evidence;
