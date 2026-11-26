// SQLite through the database built into Node.js (node:sqlite, Node 22.13+).
// No native package to compile, so `npm install` works on any computer
// without Python or C++ build tools.
// The small wrapper keeps the same API the routes already use:
//   db.prepare(sql).get(...) / .all(...) / .run(...), db.exec(sql), db.transaction(fn)
import { DatabaseSync } from "node:sqlite";

// SQLite has no boolean type: store true/false as 1/0
function toSqlValues(values) {
  return values.map((value) => (typeof value === "boolean" ? (value ? 1 : 0) : value));
}

export default class Database {
  constructor(filename) {
    this.connection = new DatabaseSync(filename);
  }

  pragma(setting) {
    this.connection.exec(`PRAGMA ${setting}`);
  }

  exec(sql) {
    this.connection.exec(sql);
    return this;
  }

  prepare(sql) {
    const statement = this.connection.prepare(sql);
    return {
      get: (...values) => statement.get(...toSqlValues(values)),
      all: (...values) => statement.all(...toSqlValues(values)),
      run: (...values) => {
        const result = statement.run(...toSqlValues(values));
        return {
          changes: Number(result.changes),
          lastInsertRowid: Number(result.lastInsertRowid)
        };
      }
    };
  }

  // Runs fn inside BEGIN/COMMIT; any error rolls everything back
  transaction(fn) {
    return (...args) => {
      this.connection.exec("BEGIN");
      try {
        const result = fn(...args);
        this.connection.exec("COMMIT");
        return result;
      } catch (error) {
        this.connection.exec("ROLLBACK");
        throw error;
      }
    };
  }

  close() {
    this.connection.close();
  }
}
