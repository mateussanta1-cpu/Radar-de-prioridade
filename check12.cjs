require('dotenv').config();
const Database = require('better-sqlite3');
const db = new Database('radar.db');
const row = db.prepare('SELECT meta_access_token FROM clients WHERE id = 1').get();
const token = row.meta_access_token || process.env.META_ACCESS_TOKEN;

const axios = require('axios');

async function test() {
  const url = `https://graph.facebook.com/v19.0/act_1436911607346654/adsets`;
  const params = {
    access_token: token,
    fields: 'id,name,campaign_id,targeting,status,insights.date_preset(last_7d){spend,impressions,reach,clicks,inline_link_clicks,ctr,cpm,frequency,actions}',
    filtering: JSON.stringify([
      { field: 'effective_status', operator: 'IN', value: ['ACTIVE'] },
      { field: 'campaign.effective_status', operator: 'IN', value: ['ACTIVE'] }
    ]),
    limit: 10
  };
  try {
    const res = await axios.get(url, { params });
    console.log(JSON.stringify(res.data.data[0], null, 2));
  } catch(e) {
    console.error(e.response?.data || e.message);
  }
}
test();
