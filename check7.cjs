const Database = require('better-sqlite3');
const db = new Database('radar.db');
const rows = db.prepare('SELECT * FROM sync_errors ORDER BY id DESC LIMIT 5').all();
console.log(rows);
