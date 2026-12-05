import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadServerEnv } from './env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

// Load `.env.local` / `.env` BEFORE reading any environment variables (JWT_SECRET, SMTP_*, RESEND_*, etc.)
loadServerEnv(serverRoot);

const [{ createApp }, { MyDailyDB }, { resolveEmailConfig }, { LocalDiskStorage }] = await Promise.all([
  import('./app.js'),
  import('./db.js'),
  import('./mailer.js'),
  import('./storage.js')
]);

const PORT = Number(process.env.PORT || 3001);
const DB_PATH = process.env.DB_PATH || path.join(serverRoot, 'data', 'mydaily.sqlite');
const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(serverRoot, 'uploads');

const db = new MyDailyDB(DB_PATH);
const storage = new LocalDiskStorage(UPLOADS_DIR, '/uploads');

await db.ensureDemoUser(storage);

const app = createApp({ db, storage, uploadsDir: UPLOADS_DIR });
const emailConfig = resolveEmailConfig();

app.listen(PORT, () => {
  console.log(`MyDaily API running on http://localhost:${PORT}`);
  if (emailConfig.mode === 'unconfigured') {
    console.log(
      'Email delivery: unconfigured (copy apps/server/.env.example -> apps/server/.env.local to send emails)'
    );
  } else {
    console.log(`Email delivery: ${emailConfig.mode} (${emailConfig.label})`);
  }
});
