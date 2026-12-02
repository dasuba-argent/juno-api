import type { QueryRunner } from 'typeorm';

// Migration definitions contain static DDL only. Keep multi-statement queries
// disabled on application connections.
export async function runMigrationStatements(
  queryRunner: QueryRunner,
  sql: string,
): Promise<void> {
  for (const statement of sql.split(';')) {
    if (statement.trim()) {
      await queryRunner.query(statement);
    }
  }
}
