// name: schema
// title: Store schema, constraints and indexes
// why: Unique id constraints give every MATCH by label and id an index seek, and the other indexes serve the smell and search queries
// severity: none
// params: none
// split: statements are separated by a semicolon at the end of a line, run them in order, header comment lines start with //
CREATE CONSTRAINT cell_id IF NOT EXISTS FOR (c:Cell) REQUIRE c.id IS UNIQUE;
CREATE CONSTRAINT range_id IF NOT EXISTS FOR (r:Range) REQUIRE r.id IS UNIQUE;
CREATE CONSTRAINT name_id IF NOT EXISTS FOR (n:Name) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT const_id IF NOT EXISTS FOR (k:Const) REQUIRE k.id IS UNIQUE;
CREATE INDEX cell_kind IF NOT EXISTS FOR (c:Cell) ON (c.kind);
CREATE INDEX cell_pos IF NOT EXISTS FOR (c:Cell) ON (c.sheet, c.col, c.row);
CREATE FULLTEXT INDEX cell_text IF NOT EXISTS FOR (c:Cell) ON EACH [c.text];
