const Database = require('better-sqlite3');
const db = new Database('radar.db');
const client = db.prepare('SELECT meta_ad_account_id, meta_access_token FROM clients WHERE id = 1').get();
console.log(client);
