// Local PostgreSQL 17 for development, no system install or admin rights.
//   npm run db:local              → start in the background (first run: copy binaries + initdb + create the DB)
//   npm run db:local -- stop      → stop
//   npm run db:local -- status
// Then: npm run db:setup (tables + data), npm run dev.
// site/.env: DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54320/student_helper
// Before deploying, put the Neon URL back in DATABASE_URL (deploy refuses a local one).
//
// The binaries come from the embedded-postgres dev dependency, but are copied to an ASCII-only folder
// (%LOCALAPPDATA%\student-helper-pg, or LOCAL_DB_DIR): PostgreSQL on Windows cannot start from a path
// with Korean characters such as "바탕 화면". The data lives in the same folder, outside OneDrive.

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.LOCAL_DB_PORT || 54320);
const DB_NAME = 'student_helper';
const USER = 'postgres';
const PASSWORD = 'postgres';
const BASE =
  process.env.LOCAL_DB_DIR || join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'student-helper-pg');
const NATIVE = join(BASE, 'native');
const DATA = join(BASE, 'data');
const LOG = join(BASE, 'postgres.log');
export const LOCAL_URL = `postgresql://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DB_NAME}`;

const platform = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform];
const pkgName = `@embedded-postgres/${platform}-${process.arch}`;
const exe = (name) => join(NATIVE, 'bin', process.platform === 'win32' ? `${name}.exe` : name);

function run(cmd, args, { allowFail = false, detach = false } = {}) {
  // detach: the server started by pg_ctl inherits our pipes and would keep spawnSync waiting forever.
  const r = spawnSync(cmd, args, { encoding: 'utf8', stdio: detach ? 'ignore' : 'pipe' });
  if (r.status !== 0 && !allowFail) {
    console.error(`${basename(cmd)} failed:\n${r.stdout || ''}${r.stderr || ''}${r.error || ''}`);
    process.exit(1);
  }
  return r;
}

/** Copies the platform binaries next to the data, once per package version. */
async function ensureBinaries() {
  const pkgDir = dirname(dirname(fileURLToPath(import.meta.resolve(pkgName))));
  const version = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).version;
  const stamp = join(NATIVE, '.version');
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === version) return;
  console.log(`copying PostgreSQL ${version} binaries to ${NATIVE}`);
  rmSync(NATIVE, { recursive: true, force: true });
  cpSync(join(pkgDir, 'native'), NATIVE, { recursive: true });
  writeFileSync(stamp, version);
}

function ensureCluster() {
  if (existsSync(join(DATA, 'PG_VERSION'))) return;
  console.log(`initdb ${DATA}`);
  const pwfile = join(tmpdir(), `pgpw-${process.pid}`);
  writeFileSync(pwfile, PASSWORD);
  try {
    // UTF-8 with the C locale: the Windows default (Korean_Korea.949) has no text search config.
    run(exe('initdb'), ['-D', DATA, '-U', USER, `--pwfile=${pwfile}`, '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C']);
  } finally {
    rmSync(pwfile, { force: true });
  }
}

const isRunning = () => run(exe('pg_ctl'), ['status', '-D', DATA], { allowFail: true }).status === 0;

async function ensureDatabase() {
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: LOCAL_URL.replace(`/${DB_NAME}`, '/postgres') });
  await client.connect();
  const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB_NAME]);
  if (!rowCount) {
    await client.query(`CREATE DATABASE ${DB_NAME}`);
    console.log(`created database ${DB_NAME}`);
  }
  await client.end();
}

const command = process.argv[2] || 'start';
if (!platform) {
  console.error(`no embedded PostgreSQL for ${process.platform}`);
  process.exit(1);
}

if (command === 'start') {
  mkdirSync(BASE, { recursive: true });
  await ensureBinaries();
  ensureCluster();
  if (!isRunning()) {
    const r = run(exe('pg_ctl'), ['start', '-D', DATA, '-l', LOG, '-w', '-o', `-p ${PORT} -c listen_addresses=127.0.0.1`], {
      allowFail: true,
      detach: true,
    });
    if (r.status !== 0) {
      console.error(`pg_ctl start failed, see ${LOG}`);
      process.exit(1);
    }
  }
  await ensureDatabase();
  console.log(`local PostgreSQL running: ${LOCAL_URL}\nlog: ${LOG}\nstop: npm run db:local -- stop`);
} else if (command === 'stop') {
  if (existsSync(DATA) && isRunning()) {
    run(exe('pg_ctl'), ['stop', '-D', DATA, '-m', 'fast', '-w']);
    console.log('stopped');
  } else {
    console.log('not running');
  }
} else if (command === 'status') {
  console.log(existsSync(DATA) && isRunning() ? `running: ${LOCAL_URL}` : 'not running');
} else {
  console.error('usage: npm run db:local [-- start|stop|status]');
  process.exit(1);
}
