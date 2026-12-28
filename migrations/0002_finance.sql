ALTER TABLE categories ADD COLUMN parent INTEGER REFERENCES categories(id) ON DELETE SET NULL;
ALTER TABLE categories ADD COLUMN icon TEXT NOT NULL DEFAULT '';
ALTER TABLE categories ADD COLUMN scope TEXT NOT NULL DEFAULT 'all';
ALTER TABLE tasks ADD COLUMN original_priority TEXT;
ALTER TABLE task_recurrences ADD COLUMN from_completion INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_recurrences ADD COLUMN next_day TEXT;
ALTER TABLE events ADD COLUMN yearly INTEGER NOT NULL DEFAULT 0;
DROP INDEX by_status;
ALTER TABLE task_occurrences RENAME TO old_occurrences;
CREATE TABLE task_occurrences(
 id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER NOT NULL REFERENCES tasks ON DELETE CASCADE,
 day TEXT NOT NULL, status TEXT NOT NULL, changed TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 snapshot TEXT, source_id INTEGER UNIQUE
);
INSERT INTO task_occurrences(task,day,status,changed) SELECT * FROM old_occurrences;
DROP TABLE old_occurrences;
CREATE UNIQUE INDEX generated_day ON task_occurrences(task,day) WHERE source_id IS NULL;
CREATE INDEX by_status ON task_occurrences(status,day);
CREATE INDEX by_task ON task_occurrences(task,day);
CREATE TABLE container_aliases(name TEXT PRIMARY KEY, alias TEXT NOT NULL);
CREATE TABLE import_batches(id INTEGER PRIMARY KEY, source TEXT NOT NULL UNIQUE, created TEXT DEFAULT CURRENT_TIMESTAMP, report TEXT);
CREATE TABLE import_mappings(batch INTEGER REFERENCES import_batches, source_table TEXT, source_id TEXT, target_table TEXT, target_id INTEGER, PRIMARY KEY(batch,source_table,source_id));

CREATE TABLE accounts(
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'cash',
 icon TEXT NOT NULL DEFAULT '',color TEXT NOT NULL DEFAULT '#5364af',opening INTEGER NOT NULL DEFAULT 0,
 notes TEXT NOT NULL DEFAULT '',archived INTEGER NOT NULL DEFAULT 0, credit_limit INTEGER, bill_day INTEGER, pay_day INTEGER
);
CREATE TABLE budgets(month TEXT PRIMARY KEY, total INTEGER NOT NULL CHECK(total>=0));
CREATE TABLE budget_limits(month TEXT REFERENCES budgets ON DELETE CASCADE,category INTEGER REFERENCES categories ON DELETE CASCADE, amount INTEGER NOT NULL CHECK(amount>=0),PRIMARY KEY(month,category));
CREATE TABLE savings_goals(month TEXT PRIMARY KEY REFERENCES budgets ON DELETE CASCADE,amount INTEGER NOT NULL CHECK(amount>=0));
CREATE TABLE subscriptions(
 id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL, icon TEXT DEFAULT '',amount INTEGER NOT NULL CHECK(amount>0),
 account INTEGER REFERENCES accounts,category INTEGER REFERENCES categories ON DELETE SET NULL,
 cycle INTEGER NOT NULL CHECK(cycle>0), anchor INTEGER NOT NULL, next_day TEXT NOT NULL, remind INTEGER DEFAULT 0,
 until_day TEXT, remaining INTEGER, state TEXT NOT NULL DEFAULT 'active', website TEXT DEFAULT '', notes TEXT DEFAULT ''
);
CREATE TABLE loans(
 id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,party TEXT, direction TEXT NOT NULL CHECK(direction IN ('borrowed','lent')),
 account INTEGER REFERENCES accounts,category INTEGER REFERENCES categories ON DELETE SET NULL,
 principal INTEGER NOT NULL CHECK(principal>0), start TEXT NOT NULL, first_day TEXT NOT NULL, mode TEXT NOT NULL,
 rate INTEGER NOT NULL, periods INTEGER NOT NULL, payment INTEGER NOT NULL, notes TEXT, terms TEXT
);
CREATE TABLE loan_installments(loan INTEGER REFERENCES loans ON DELETE CASCADE, seq INTEGER, day TEXT NOT NULL,principal INTEGER NOT NULL,interest INTEGER NOT NULL,balance INTEGER NOT NULL, PRIMARY KEY(loan,seq));
CREATE TABLE transactions(
 id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK(kind IN('income','expense','transfer','borrowed','lent','repay','collect','adjust')),
 title TEXT NOT NULL, day TEXT NOT NULL, account INTEGER NOT NULL REFERENCES accounts, destination INTEGER REFERENCES accounts,
 amount INTEGER NOT NULL, interest INTEGER NOT NULL DEFAULT 0 CHECK(interest>=0),
 category INTEGER REFERENCES categories ON DELETE SET NULL,notes TEXT NOT NULL DEFAULT '',
 pending INTEGER NOT NULL DEFAULT 0, loan INTEGER REFERENCES loans, seq INTEGER,
 task INTEGER REFERENCES tasks ON DELETE SET NULL,event INTEGER REFERENCES events ON DELETE SET NULL,
 UNIQUE(loan,seq), CHECK(kind='adjust' OR amount>0),
 CHECK((kind='transfer' AND destination IS NOT NULL AND destination!=account) OR (kind!='transfer' AND destination IS NULL))
);
CREATE INDEX transaction_date ON transactions(day);
CREATE TABLE subscription_occurrences(subscription INTEGER REFERENCES subscriptions, day TEXT, entry INTEGER UNIQUE REFERENCES transactions ON DELETE CASCADE, PRIMARY KEY(subscription,day));
CREATE TABLE loan_payments(loan INTEGER REFERENCES loans, seq INTEGER, entry INTEGER UNIQUE REFERENCES transactions ON DELETE CASCADE, PRIMARY KEY(loan,seq));
CREATE TABLE finance_tags(resource TEXT NOT NULL, target INTEGER NOT NULL, tag INTEGER REFERENCES tags ON DELETE CASCADE,PRIMARY KEY(resource,target,tag));
CREATE VIEW ledger AS SELECT t.*,CASE kind WHEN 'expense' THEN -amount WHEN 'income' THEN amount WHEN 'repay' THEN -interest WHEN 'collect' THEN interest ELSE 0 END AS flow,
 CASE WHEN kind IN ('expense','transfer','lent','repay') THEN -amount ELSE amount END AS delta,
 s.subscription,s.day AS scheduled FROM transactions t LEFT JOIN subscription_occurrences s ON s.entry=t.id;
CREATE VIEW transaction_postings AS
 SELECT id AS entry,account,day,delta FROM ledger WHERE pending=0
 UNION ALL SELECT id,destination,day,amount FROM transactions WHERE pending=0 AND kind='transfer';
CREATE VIEW account_totals AS SELECT a.*,a.opening+COALESCE((SELECT sum(delta) FROM transaction_postings WHERE account=a.id),0) AS balance FROM accounts a;

-- A source schedule may round differently than the local cents-based forecast.
CREATE TABLE original_installments(
 loan INTEGER REFERENCES loans ON DELETE CASCADE,seq INTEGER,day TEXT NOT NULL,
 principal INTEGER NOT NULL,interest INTEGER NOT NULL,balance INTEGER NOT NULL,
 rate INTEGER NOT NULL,payment INTEGER NOT NULL,PRIMARY KEY(loan,seq)
);
