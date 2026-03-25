const Database = require('better-sqlite3');
const db = new Database('radar.db');
const row = db.prepare('SELECT melhor_publico, pior_publico, observacao_publico FROM ai_priority_analyses ORDER BY id DESC LIMIT 1').get();
console.log(row);
