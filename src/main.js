const http = require('node:http');
http.createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json');
    response.statusCode = request.url === '/health' ? 200 : 404;
    response.end(JSON.stringify({ fixture: 'pp-http', ready: response.statusCode === 200 }));
}).listen(3000, '127.0.0.1');
