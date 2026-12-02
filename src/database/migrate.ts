import '../load-local-env.js';
import 'reflect-metadata';
import { createDataSource } from './data-source.js';

const database = await createDataSource().initialize();
try {
  const migrations = await database.runMigrations();
  console.log(`Applied ${migrations.length} migration(s).`);
} finally {
  await database.destroy();
}
