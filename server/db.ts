import { Pool } from 'pg';
import dotenv from 'dotenv';

// Load the variables from the .env file into Node's process.env object
dotenv.config();

// Initialize the PostgreSQL connection pool using our environment variables
const pool = new Pool({
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
    host: process.env.PGHOST,
    port: parseInt(process.env.PGPORT || '5432'),
    database: process.env.PGDATABASE,
});

// Test the connection immediately on startup to catch auth errors early
pool.on('connect', () => {
    console.log('Successfully connected to the PostgreSQL database.');
});

pool.on('error', (err) => {
    console.error('Unexpected error on idle client', err);
    process.exit(-1);
});

// Export the pool so other files (like our routers) can use it to run queries
export default pool;