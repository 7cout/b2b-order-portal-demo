import type pg from 'pg';
import { pool } from './pool.js';

export type DbClient = Pick<pg.PoolClient, 'query'>;

export class TransactionManager {
  public async withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('[db] Ошибка при выполнении ROLLBACK:', rollbackErr);
      }
      throw err;
    } finally {
      client.release();
    }
  }
}

export const txManager = new TransactionManager();
