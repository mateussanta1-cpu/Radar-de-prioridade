const axios = require('axios');

async function test() {
  try {
    const res = await axios.post('http://localhost:3000/api/clients/1/sync', { datePreset: 'last_7d' });
    console.log(JSON.stringify(res.data, null, 2));
  } catch(e) {
    console.error(e.response?.data || e.message);
  }
}
test();
