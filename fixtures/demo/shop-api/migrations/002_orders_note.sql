-- up
ALTER TABLE orders ADD COLUMN note text;

-- down
ALTER TABLE orders DROP COLUMN note;
