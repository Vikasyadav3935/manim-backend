require('dotenv').config();
const { Client } = require('pg');
const fs = require('fs');
const path = require('path');

async function migrateDatabase() {
  const client = new Client({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: {
      rejectUnauthorized: false
    }
  });

  try {
    console.log('Connecting to database...');
    await client.connect();
    console.log('✅ Connected to PostgreSQL database!');

    // Read and execute migration file
    const migrationPath = path.join(__dirname, '../migrate-database.sql');
    const migration = fs.readFileSync(migrationPath, 'utf8');

    console.log('\nRunning migration...');
    await client.query(migration);

    console.log('✅ Migration completed successfully!');
    console.log('\nNew features added:');
    console.log('  - Chat sessions');
    console.log('  - Chat messages');
    console.log('  - Quality selection');
    console.log('  - Session tracking in usage table');

    // Verify tables
    const result = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);

    console.log('\nTables in database:');
    result.rows.forEach(row => {
      console.log(`  ✓ ${row.table_name}`);
    });

  } catch (error) {
    console.error('\n❌ Error running migration:');
    console.error(error.message);

    if (error.code === '23505') {
      console.error('\n⚠️  Duplicate key error - migration may have already been run');
    }

    process.exit(1);
  } finally {
    await client.end();
  }
}

migrateDatabase();
