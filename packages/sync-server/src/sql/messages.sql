
CREATE TABLE IF NOT EXISTS messages_binary
  (timestamp TEXT PRIMARY KEY,
   is_encrypted BOOLEAN,
   content bytea);

CREATE TABLE IF NOT EXISTS messages_merkles
  (id INTEGER PRIMARY KEY,
   merkle TEXT);
