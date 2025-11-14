require('dotenv').config();
const { Client } = require('pg');
const fs = require('fs');
const path = require('path');

async function setupDatabase() {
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

    // Read and execute schema file
    const schemaPath = path.join(__dirname, '../database-schema.sql');
    const schema = fs.readFileSync(schemaPath, 'utf8');

    console.log('\nExecuting database schema...');
    await client.query(schema);

    console.log('✅ Database schema created successfully!');
    console.log('\nTables created:');
    console.log('  - users');
    console.log('  - api_keys');
    console.log('  - usage');
    console.log('  - subscriptions');

    // Verify tables
    const result = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);

    console.log('\nVerified tables in database:');
    result.rows.forEach(row => {
      console.log(`  ✓ ${row.table_name}`);
    });

  } catch (error) {
    console.error('\n❌ Error setting up database:');
    console.error(error);

    if (error.message.includes('timeout') || error.message.includes('ECONNREFUSED')) {
      console.error('\n⚠️  Connection issue detected!');
      console.error('\nPlease check:');
      console.error('1. RDS security group allows your IP address');
      console.error('2. Database credentials in .env are correct');
      console.error('3. Database is running and accessible');
      console.error('\nTo fix security group:');
      console.error('   AWS Console → RDS → database-1 → Security Group');
      console.error('   → Edit inbound rules → Add PostgreSQL (5432) from My IP');
    }

    process.exit(1);
  } finally {
    await client.end();
  }
}

setupDatabase();
