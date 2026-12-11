// Apply database migrations (they also run automatically when the API starts).
import { openDatabase } from '@kit/db';
const d = await openDatabase();
await d.close();
console.log('Database is up to date.');
