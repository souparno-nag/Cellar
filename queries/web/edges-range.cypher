// name: edges-range
// title: Reads through a range among the cells in the graph panel
// why: The graph panel draws a neighbourhood. This returns each cell that reads a range covering another cell shown, with the range, so the panel can draw the range as a node.
// severity: none
// params: ids (list of cell ids)
UNWIND $ids AS id
MATCH (a:Cell {id: id})-[:READS]->(r:Range)-[:COVERS]->(b:Cell)
WHERE b.id IN $ids
RETURN a.id AS source, r.id AS range, b.id AS target;
