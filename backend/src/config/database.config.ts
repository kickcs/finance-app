import { registerAs } from '@nestjs/config';

export const DATABASE_POOL_CONFIG = {
  max: 20,
  // Idle connections are never closed: opening the app after a pause fires ~14 requests at once,
  // and reopening that many connections on the server's slow CPU added about half a second.
  idleTimeoutMillis: 0,
  connectionTimeoutMillis: 5000,
  statement_timeout: 15000,
};

export default registerAs('database', () => ({
  host: process.env.DATABASE_HOST || 'localhost',
  port: parseInt(process.env.DATABASE_PORT || '5432', 10),
  database: process.env.DATABASE_NAME || 'my_finance',
  username: process.env.DATABASE_USERNAME || 'postgres',
  password: process.env.DATABASE_PASSWORD || 'postgres',
}));
