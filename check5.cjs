const Database = require('better-sqlite3');
const db = new Database('radar.db');
const row = db.prepare('SELECT * FROM sync_summaries ORDER BY id DESC LIMIT 1').get();
console.log(row);
