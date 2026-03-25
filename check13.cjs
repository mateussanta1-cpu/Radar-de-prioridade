const Database = require('better-sqlite3');
const db = new Database('radar.db');
const row = db.prepare('SELECT adset_level_data_json FROM meta_account_snapshots ORDER BY id DESC LIMIT 1').get();
console.log(JSON.stringify(JSON.parse(row.adset_level_data_json)[0], null, 2));
