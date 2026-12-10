// name: inconsistent-formula
// title: One formula differs from identical neighbours on both sides
// why: A formula whose two neighbours above and below (or left and right) share one shape while it has another is usually a broken fill or a one-off edit. Only anchored runs count: at least one neighbour must itself match a further neighbour, so alternating patterns and three-cell runs give nothing. A cell qualifying both ways is reported once, as vertical.
// severity: high
// params: none
MATCH (up:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(c:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(dn:Cell {kind: 'formula'})
WHERE up.r1c1 = dn.r1c1 AND c.r1c1 <> up.r1c1
  AND ( EXISTS { (uu:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(up) WHERE uu.r1c1 = up.r1c1 }
     OR EXISTS { (dn)-[:DOWN {gap: 0}]->(dd:Cell {kind: 'formula'}) WHERE dd.r1c1 = dn.r1c1 } )
RETURN 'inconsistent-formula' AS smell, c.id AS cell, 'high' AS severity,
       {formula: c.formula, neighbour: up.id, neighbour_formula: up.formula} AS evidence
UNION ALL
MATCH (lf:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(c:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(rt:Cell {kind: 'formula'})
WHERE lf.r1c1 = rt.r1c1 AND c.r1c1 <> lf.r1c1
  AND ( EXISTS { (ll:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(lf) WHERE ll.r1c1 = lf.r1c1 }
     OR EXISTS { (rt)-[:RIGHT {gap: 0}]->(rr:Cell {kind: 'formula'}) WHERE rr.r1c1 = rt.r1c1 } )
  AND NOT EXISTS {
    (u2:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(c)-[:DOWN {gap: 0}]->(d2:Cell {kind: 'formula'})
    WHERE u2.r1c1 = d2.r1c1 AND c.r1c1 <> u2.r1c1
      AND ( EXISTS { (uu2:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(u2) WHERE uu2.r1c1 = u2.r1c1 }
         OR EXISTS { (d2)-[:DOWN {gap: 0}]->(dd2:Cell {kind: 'formula'}) WHERE dd2.r1c1 = d2.r1c1 } ) }
RETURN 'inconsistent-formula' AS smell, c.id AS cell, 'high' AS severity,
       {formula: c.formula, neighbour: lf.id, neighbour_formula: lf.formula} AS evidence;
