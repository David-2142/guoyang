// Production wiring: real Neon client, global fetch and process.env (read per request).

import { getSql } from './db.js';
import { createHandlers } from './handlers.js';

export const handlers = createHandlers({
  getSql: () => getSql(process.env),
  fetch: (...args) => fetch(...args),
  get env() {
    return process.env;
  },
});
