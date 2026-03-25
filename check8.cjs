const http = require('http');

const req = http.request({
  hostname: 'localhost',
  port: 3000,
  path: '/api/clients/1/sync',
  method: 'POST',
  headers: {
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
