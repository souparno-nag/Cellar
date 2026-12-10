// name: covered
// title: Populated cells among the given ids
// why: Range checks count only the cells that hold something, so enumerated range addresses are filtered here
// severity: none
// params: ids (list of cell ids)
UNWIND $ids AS id
MATCH (c:Cell {id: id})
WHERE c.kind <> 'empty'
RETURN c.id AS cell
ORDER BY cell;
