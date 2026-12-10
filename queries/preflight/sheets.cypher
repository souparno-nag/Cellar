// name: sheets
// title: Sheet names and used ranges
// why: Preflight builds its Resolver from the Store's sheets, so it validates proposed formulas against the real workbook
// severity: none
// params: none
MATCH (s:Sheet)
RETURN s.name AS name, s.used_range AS used_range
ORDER BY name;
