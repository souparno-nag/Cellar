// name: reads-blank-or-text
// title: Formula reads a blank cell, or text in arithmetic
// why: A formula that points straight at an empty cell usually has a wrong address, and a label read inside arithmetic evaluates to an error or silently to zero. Only direct reads count; a blank cell inside a range is normal and is ignored, and a plain reference or unary minus on a label is not arithmetic. A number stored as text (for example "36") is not a label: Excel converts it in arithmetic and the result is right.
// severity: medium
// params: none
MATCH (f:Cell {kind: 'formula'})-[:READS {via: 'direct'}]->(x:Cell)
WHERE x.kind = 'empty' OR (x.kind = 'label' AND f.arith = true AND toFloat(x.text) IS NULL)
RETURN 'reads-blank-or-text' AS smell, f.id AS cell, 'medium' AS severity,
       {target: x.id, target_kind: x.kind} AS evidence;
