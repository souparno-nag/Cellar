// name: hardcoded-in-formula-run
// title: A typed number sits inside a run of identical formulas
// why: A number typed over one formula in a filled run (same shape above and below, or left and right) will not update when its inputs change. A cell qualifying both ways is reported once, as vertical.
// severity: high
// params: none
MATCH (up:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:DOWN {gap: 0}]->(dn:Cell {kind: 'formula'})
WHERE up.r1c1 = dn.r1c1
RETURN 'hardcoded-in-formula-run' AS smell, p.id AS cell, 'high' AS severity,
       {value: p.value, neighbour_formula: up.formula} AS evidence
UNION ALL
MATCH (lf:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:RIGHT {gap: 0}]->(rt:Cell {kind: 'formula'})
WHERE lf.r1c1 = rt.r1c1
  AND NOT EXISTS { (u2:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(p)-[:DOWN {gap: 0}]->(d2:Cell {kind: 'formula'}) WHERE u2.r1c1 = d2.r1c1 }
RETURN 'hardcoded-in-formula-run' AS smell, p.id AS cell, 'high' AS severity,
       {value: p.value, neighbour_formula: lf.formula} AS evidence;
