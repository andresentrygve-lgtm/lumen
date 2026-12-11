// Kjør Lumen uten Electron: åpne http://127.0.0.1:7400/control og /output i en nettleser.
import path from 'node:path';
import { startCore } from './core.js';

const dataDir = process.env.LUMEN_DATA || path.resolve('data');
const core = await startCore({ dataDir, port: +(process.env.PORT || 7400) });
const stop = async () => { await core.close(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
