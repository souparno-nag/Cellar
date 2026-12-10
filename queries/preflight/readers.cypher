// name: readers
// title: Cells that read a frontier directly or through a range
// why: The cycle check searches the dependents of an edited cell with the edited reads overlaid, so it needs one hop at a time
// severity: none
// params: frontier (list of cell ids)
UNWIND $frontier AS id
MATCH (c:Cell {id: id})<-[:READS]-(x:Cell)
RETURN c.id AS from, x.id AS reader
UNION ALL
UNWIND $frontier AS id
MATCH (c:Cell {id: id})<-[:COVERS]-(:Range)<-[:READS]-(x:Cell)
RETURN c.id AS from, x.id AS reader;
