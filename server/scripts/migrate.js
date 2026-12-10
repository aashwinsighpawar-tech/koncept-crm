const { getDb } = require('../db');

const db = getDb();
const row = db.prepare('SELECT COUNT(*) AS cnt FROM schema_migrations').get();
console.log(`Database migrated successfully (${row.cnt} migration(s) applied).`);
