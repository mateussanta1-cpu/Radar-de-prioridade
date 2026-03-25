const http = require('http');

const req = http.request({
  hostname: 'localhost',
  port: 3000,
  path: '/api/sync-all-clients',
  method: 'POST',
  headers: {
    'x-internal-sync-secret': 'radar-secret-123',
    'Content-Type': 'application/json'
  }
}, res => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => console.log(data));
});

req.on('error', error => console.error(error));
req.write('{}');
req.end();
