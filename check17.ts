import { parseAudienceData } from './src/utils/audienceParser';
import Database from 'better-sqlite3';

const db = new Database('radar.db');
const row = db.prepare('SELECT adset_level_data_json FROM meta_account_snapshots ORDER BY id DESC LIMIT 1').get();

const parsed = parseAudienceData(row.adset_level_data_json, 'gerar mensagens no WhatsApp');
console.log(JSON.stringify(parsed, null, 2));
