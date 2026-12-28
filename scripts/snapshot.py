#!/usr/bin/python3
"""Make and verify consistent SQLite snapshots. The target must be new."""
import json
from pathlib import Path
import sqlite3
import sys

source=Path(sys.argv[1]).resolve(strict=True)
assert source.is_file()
with sqlite3.connect(source.as_uri()+'?mode=ro',uri=True) as db:
    db.execute('PRAGMA query_only=ON')
    if len(sys.argv)>2:
        dest=Path(sys.argv[2])
        if dest.exists():
            raise FileExistsError(dest)
        with sqlite3.connect(dest) as target:
            db.backup(target)
            if target.execute('PRAGMA integrity_check').fetchone()[0]!='ok':
                raise RuntimeError('corrupt snapshot')
    if db.execute('PRAGMA integrity_check').fetchone()[0]!='ok' or db.execute('PRAGMA foreign_key_check').fetchone():
        raise RuntimeError('database validation failed')
    names=[i[0] for i in db.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%'")]
    print(json.dumps({key:db.execute('select count(*) from "'+key.replace('"','""')+'"').fetchone()[0] for key in names},sort_keys=True))
