import { hashPassword } from './auth.mjs';

let password = process.argv[2];
if (!password && !process.stdin.isTTY) {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  password = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
}
if (!password) {
  console.error('Pass a password as an argument or pipe it over stdin.');
  process.exit(1);
}

console.log(await hashPassword(password));
