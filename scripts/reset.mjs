// Deletes the local review data: npm run reset

import { REVIEW_DATABASE, deleteDatabase } from './lib/database.mjs';
import { isPortInUse, readPort } from './lib/port.mjs';

const port = readPort();
if (await isPortInUse(port)) {
  console.error([
    `A server is running on port ${port}. Stop it first (Ctrl+C in its window), then run npm run reset again.`,
    'If the review uses another port, set it: PORT=3001 npm run reset'
  ].join('\n'));
  process.exit(1);
}

console.log(deleteDatabase(REVIEW_DATABASE)
  ? 'Local review data deleted. npm start creates fresh sample data.'
  : 'There is no local review data to delete.');
