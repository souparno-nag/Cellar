// name: plugs
// title: Typed numbers beside impacted formulas of the same shape
// why: A typed number between two formulas of one shape will not update when the formula beside it changes
// severity: high
// params: ids (list of impacted cell ids)
UNWIND $ids AS id
MATCH (d:Cell {id: id})-[:DOWN {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:DOWN {gap: 0}]->(q:Cell {kind: 'formula'})
WHERE d.kind = 'formula' AND q.r1c1 = d.r1c1
RETURN DISTINCT p.id AS plug, p.value AS value, d.id AS beside, q.formula AS neighbour_formula
UNION ALL
UNWIND $ids AS id
MATCH (q:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:DOWN {gap: 0}]->(d:Cell {id: id})
WHERE d.kind = 'formula' AND q.r1c1 = d.r1c1
RETURN DISTINCT p.id AS plug, p.value AS value, d.id AS beside, q.formula AS neighbour_formula
UNION ALL
UNWIND $ids AS id
MATCH (d:Cell {id: id})-[:RIGHT {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:RIGHT {gap: 0}]->(q:Cell {kind: 'formula'})
WHERE d.kind = 'formula' AND q.r1c1 = d.r1c1
RETURN DISTINCT p.id AS plug, p.value AS value, d.id AS beside, q.formula AS neighbour_formula
UNION ALL
UNWIND $ids AS id
MATCH (q:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:RIGHT {gap: 0}]->(d:Cell {id: id})
WHERE d.kind = 'formula' AND q.r1c1 = d.r1c1
RETURN DISTINCT p.id AS plug, p.value AS value, d.id AS beside, q.formula AS neighbour_formula;
