const axios = require('axios');
const Database = require('better-sqlite3');
const db = new Database('radar.db');

async function test() {
  const client = db.prepare("SELECT * FROM clients WHERE meta_ad_account_id IS NOT NULL LIMIT 1").get();
  const META_ACCESS_TOKEN = client.meta_access_token || process.env.META_ACCESS_TOKEN;
  const META_API_VERSION = 'v19.0';
  const url = `https://graph.facebook.com/${META_API_VERSION}/${client.meta_ad_account_id}/adsets`;
  const params = {
    access_token: META_ACCESS_TOKEN,
    fields: 'id,name,campaign_id,targeting,status',
    filtering: JSON.stringify([
      { field: 'status', operator: 'IN', value: ['ACTIVE'] },
      { field: 'campaign.effective_status', operator: 'IN', value: ['ACTIVE'] }
    ]),
    limit: 1000
  };

  try {
    const response = await axios.get(url, { params });
    console.log(response.data.data.length);
  } catch (error) {
    console.error(error.response?.data || error.message);
  }
}

test();
