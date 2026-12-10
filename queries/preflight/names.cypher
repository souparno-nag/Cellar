// name: names
// title: Defined names
// why: Preflight tells an undefined name from a defined one, so it needs every name and its scope
// severity: none
// params: none
MATCH (n:Name)
RETURN n.name AS name, n.scope AS scope, n.refers_to AS refers_to
ORDER BY n.id;
