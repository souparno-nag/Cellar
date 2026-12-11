// name: edges-direct
// title: Direct reads among the cells in the graph panel
// why: The graph panel draws a neighbourhood. This returns each cell that reads another cell directly, among the cells shown. The source is the dependent.
// severity: none
// params: ids (list of cell ids)
UNWIND $ids AS id
MATCH (a:Cell {id: id})-[:READS]->(b:Cell)
WHERE b.id IN $ids
RETURN a.id AS source, b.id AS target;
