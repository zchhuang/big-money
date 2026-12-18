BEGIN TRANSACTION;

-- Big Money: money someone owes the user back for one transaction. The row's
-- id is the transaction's id. Tracking only: no balance or budget reads it.
CREATE TABLE money_owed
  (id TEXT PRIMARY KEY,
   person TEXT,
   amount INTEGER,
   repaid INTEGER DEFAULT 0,
   repaid_date TEXT,
   method TEXT,
   tombstone INTEGER DEFAULT 0);

COMMIT;
