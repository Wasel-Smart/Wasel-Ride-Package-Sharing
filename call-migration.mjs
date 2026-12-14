import fetch from 'node-fetch';

const SERVICE_ROLE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFia3BwdXByeWRvY2Njcml1aXRrIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5NjA2NjI4MiwiZXhwIjoyMTExNjQyMjgyfQ.IkQvJ2rN2Ykq9Pmpewv7BPliz0fw6BH1T7FanwbCKuQ';

async function callMigration() {
  try {
    const response = await fetch('https://abkppuprydocccriuitk.supabase.co/functions/v1/run-migration', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
    });

    const result = await response.text();
    console.log('Response status:', response.status);
    console.log('Response:', result);
  } catch (error) {
    console.error('Error:', error);
  }
}

callMigration();