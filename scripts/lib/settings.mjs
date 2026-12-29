// Asks for private settings in the terminal and keeps them in .env, which Git ignores.

import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const ENV_FILE = '.env'; // npm runs every script in the project folder

/** Reads one line typed or pasted in the terminal. A secret is not shown. */
export function ask(question, { isSecret = false } = {}) {
  if (!process.stdin.isTTY) throw new Error('Run this in a terminal.');
  return new Promise(resolve => {
    const { stdin, stdout } = process;
    let answer = '';
    stdout.write(question);
    stdin.setRawMode(true).setEncoding('utf8').resume();
    stdin.on('data', function onData(chunk) {
      for (const key of chunk) {
        if (key === '\u0003') process.exit(130); // Ctrl+C
        if (key === '\r' || key === '\n') {
          stdin.off('data', onData).setRawMode(false).pause();
          stdout.write('\n');
          resolve(answer.trim());
          return;
        }
        const isDelete = key === '\u007f';
        if (!isSecret) stdout.write(isDelete ? (answer && '\b \b') : key);
        answer = isDelete ? answer.slice(0, -1) : answer + key;
      }
    });
  });
}

/** Adds or replaces these values and keeps every other line of .env. */
export function saveSettings(settings) {
  const lines = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8').trimEnd().split('\n') : [];
  const kept = lines.filter(line => !Object.keys(settings).some(name => line.startsWith(`${name}=`)));
  const added = Object.entries(settings).map(([name, value]) => `${name}=${value}`);
  writeFileSync(ENV_FILE, [...kept, ...added, ''].join('\n'), { mode: 0o600 });
  chmodSync(ENV_FILE, 0o600);
}
