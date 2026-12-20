import readline from 'node:readline';
import { createAccount, createAuth, listAccounts, migrate, setPassword } from './auth.js';

// npm run account -- create <email> [--admin] [--name "Full Name"]
// npm run account -- password <email>
// npm run account -- list
//
// There is no public sign-up. This is how the admin's account is made and how
// a forgotten password is replaced; a driver gets their account by an
// invitation from the admin page instead. The password is typed at a prompt (or piped
// in on two lines) and is never echoed, logged or taken from the command line.
const [command, ...args] = process.argv.slice(2);
const nameAt = args.indexOf('--name');
const email = args.find((a, i) => !a.startsWith('--') && (nameAt < 0 || i !== nameAt + 1));
const name = nameAt >= 0 ? args[nameAt + 1] ?? null : null;
const usage = 'usage: npm run account -- create <email> [--admin] [--name "Full Name"] | password <email> | list';

// One line reader for the whole run, so piped answers are never lost between prompts.
const tty = Boolean(process.stdin.isTTY);
let rl;
let muted = false;
const lines = [];
const waiting = [];
function reader() {
  if (rl) return rl;
  rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: tty });
  rl._writeToOutput = (s) => { if (!muted) rl.output.write(s); }; // typed characters are not echoed while muted
  rl.on('line', (line) => { const next = waiting.shift(); if (next) next(line); else lines.push(line); });
  rl.on('close', () => { for (const next of waiting.splice(0)) next(null); });
  return rl;
}

async function ask(question, { hidden = false } = {}) {
  reader();
  process.stdout.write(question);
  muted = hidden;
  const answer = lines.length ? lines.shift() : await new Promise((resolve) => waiting.push(resolve));
  muted = false;
  if (hidden && tty) process.stdout.write('\n');
  if (answer == null) throw new Error('no answer given');
  return answer;
}

async function newPassword() {
  const first = await ask('Password: ', { hidden: true });
  const again = await ask('Again: ', { hidden: true });
  if (first !== again) throw new Error('the two passwords do not match');
  return first;
}

try {
  if (!['create', 'password', 'list'].includes(command) || (command !== 'list' && !email)) throw new Error(usage);
  // Nothing is served from here, so Better Auth's start-up advice about the site's address is left out.
  const auth = createAuth({ logger: { level: 'error' } });
  await migrate(auth);
  if (command === 'list') {
    const accounts = await listAccounts(auth);
    for (const a of accounts) console.log(`${a.email}  ${a.privileges.join(', ') || 'no privileges'}${a.driverId == null ? '' : `  driver ${a.driverId}`}`);
    if (!accounts.length) console.log('no accounts yet');
  } else if (command === 'create') {
    const account = await createAccount(auth, { email, password: await newPassword(), name, admin: args.includes('--admin') });
    console.log(`made ${account.email} (${account.privileges.join(', ') || 'no privileges'})`);
  } else {
    const account = await setPassword(auth, email, await newPassword());
    console.log(`new password set for ${account.email}; it is signed out everywhere`);
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  rl?.close();
}
