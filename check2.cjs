const Database = require('better-sqlite3');
const db = new Database('radar.db');
const rows = db.prepare('SELECT id, client_id, created_at, adset_level_data_json FROM meta_account_snapshots ORDER BY id DESC LIMIT 5').all();
console.log(rows);
