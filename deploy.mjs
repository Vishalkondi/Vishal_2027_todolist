// Puts the site on Vercel. Run: node deploy.mjs   Safe to run again: finished steps are skipped.
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(dirname(fileURLToPath(import.meta.url)));
const NAME = 'vishal-2027', CLI = process.env.VERCEL_CLI || 'npx --yes vercel@69.12.0', MARK = '.vercel/setup.json';
const run = (args, input, quiet) => spawnSync(CLI + ' ' + args, { shell: true, input, stdio: [input == null ? 'inherit' : 'pipe', quiet ? 'pipe' : 'inherit', quiet ? 'pipe' : 'inherit'] });
const must = (what, args, input) => { console.log('\n> ' + what); if (run(args, input).status !== 0) { console.error(`\nStopped at: ${what}\nCopy the message above and send it to Claude. You can run this again after fixing it.`); process.exit(1); } };
const done = existsSync(MARK) ? JSON.parse(readFileSync(MARK)) : {};
const mark = k => { done[k] = 1; mkdirSync('.vercel', { recursive: true }); writeFileSync(MARK, JSON.stringify(done)); };

if (+process.versions.node.split('.')[0] < 20) { console.error('Please install Node.js 20 or newer from nodejs.org, then run this again.'); process.exit(1); }
if (run('whoami', null, true).status !== 0) must('Sign in to Vercel', 'login');
if (!done.link) {
  console.log('\n> Create the project'); run('project create ' + NAME);   // carries on if it already exists
  must('Connect this folder to the project', `link --yes --project ${NAME}`); mark('link');
}
if (!done.store) { must('Create private storage', `blob create-store ${NAME}-data --access private --region bom1 --yes`); mark('store'); }
if (!done.env) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let pw; do { pw = (await rl.question('\nChoose a password for your site, at least 10 characters: ')).trim(); } while (pw.length < 10);
  rl.close();
  const salt = randomBytes(16).toString('hex'), hash = scryptSync(pw, salt, 32).toString('hex');
  if (!done.pw) { must('Save the password (scrambled)', 'env add APP_PASSWORD -e production --sensitive --yes', salt + ':' + hash); mark('pw'); }
  must('Save the sign-in key', 'env add SESSION_SECRET -e production --sensitive --yes', randomBytes(32).toString('hex')); mark('env');
}
must('Deploy', 'deploy --prod --yes');
console.log('\nDone. Your site link is printed above. Open it and sign in with your password.');
