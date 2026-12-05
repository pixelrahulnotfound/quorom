import { createServer } from './http.js';
import { config } from './config.js';

const server = createServer();
server.listen(config.port, () => {
  console.log(`shop-api listening on ${config.port}`);
});
