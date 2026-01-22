/**
 * Gmail Search Stage - Search Gmail via gog CLI
 *
 * @example
 * import { Lobster } from 'lobster-sdk';
 * import { gmailSearch } from 'lobster/recipes/gmail';
 *
 * new Lobster()
 *   .pipe(gmailSearch({ query: 'newer_than:1d', max: 20 }))
 *   .pipe(emails => emails.filter(e => e.unread));
 */

import { spawn } from 'node:child_process';

/**
 * Run gog command
 * @param {string[]} argv
 * @param {Object} options
 * @returns {Promise<{stdout: string, stderr: string}>}
 */
function runGog(argv, { env, cwd }) {
  return new Promise((resolve, reject) => {
    const child = spawn('gog', argv, {
      env,
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });

    child.on('error', (err) => {
      if (err?.code === 'ENOENT') {
        reject(new Error('gog not found on PATH (install steipete/gog from ClawdHub)'));
        return;
      }
      reject(err);
    });

    child.on('close', (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`gog failed (${code}): ${stderr.trim() || stdout.trim()}`));
      }
    });
  });
}

/**
 * Create a Gmail search stage
 *
 * @param {Object} options
 * @param {string} [options.query='newer_than:1d'] - Gmail search query
 * @param {number} [options.max=20] - Maximum results
 * @param {string} [options.account] - Gmail account to use
 * @returns {Object} Stage object with run method
 */
export function gmailSearch(options = {}) {
  const query = options.query ?? 'newer_than:1d';
  const max = options.max ?? 20;
  const account = options.account;

  return {
    type: 'gmail.search',
    query,
    max,

    async run({ input, ctx }) {
      // Drain input
      for await (const _ of input) {
        // no-op
      }

      const env = { ...ctx.env };
      if (account) {
        env.GOG_ACCOUNT = String(account);
      }

      const argv = [
        'gmail', 'search',
        String(query),
        '--max', String(max),
        '--json',
        '--no-input',
      ];

      const { stdout } = await runGog(argv, { env, cwd: process.cwd() });

      let parsed;
      try {
        parsed = JSON.parse(stdout.trim() || '[]');
      } catch {
        throw new Error('gog gmail search returned non-JSON output');
      }

      const items = Array.isArray(parsed) ? parsed : [parsed];

      return {
        output: (async function* () {
          for (const item of items) {
            yield item;
          }
        })(),
      };
    },
  };
}
