/**
 * Gmail Send Stage - Send email via gog CLI
 *
 * @example
 * import { Lobster, approve } from 'lobster-sdk';
 * import { gmailSend } from 'lobster/recipes/gmail';
 *
 * new Lobster()
 *   .pipe(() => [{ to: 'a@b.com', subject: 'Hi', body: 'Hello' }])
 *   .pipe(approve({ prompt: 'Send these emails?' }))
 *   .pipe(gmailSend());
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
 * Create a Gmail send stage
 *
 * Expects input items with: to, subject, body
 * Optionally: cc, bcc, account
 *
 * @param {Object} [options]
 * @param {string} [options.account] - Gmail account to use
 * @param {boolean} [options.dryRun=false] - Log but don't actually send
 * @returns {Object} Stage object with run method
 */
export function gmailSend(options = {}) {
  const account = options.account;
  const dryRun = options.dryRun === true;

  return {
    type: 'gmail.send',
    dryRun,

    async run({ input, ctx }) {
      const results = [];

      for await (const item of input) {
        const { to, subject, body, cc, bcc } = item;

        if (!to || !subject || !body) {
          results.push({
            ...item,
            sent: false,
            error: 'Missing required fields: to, subject, body',
          });
          continue;
        }

        if (dryRun) {
          results.push({
            ...item,
            sent: false,
            dryRun: true,
          });
          continue;
        }

        const env = { ...ctx.env };
        if (account || item.account) {
          env.GOG_ACCOUNT = String(account || item.account);
        }

        const argv = [
          'gmail', 'send',
          '--to', String(to),
          '--subject', String(subject),
          '--body', String(body),
        ];

        if (cc) {
          argv.push('--cc', String(cc));
        }
        if (bcc) {
          argv.push('--bcc', String(bcc));
        }

        try {
          await runGog(argv, { env, cwd: process.cwd() });
          results.push({
            ...item,
            sent: true,
          });
        } catch (err) {
          results.push({
            ...item,
            sent: false,
            error: err?.message ?? String(err),
          });
        }
      }

      return {
        output: (async function* () {
          for (const result of results) {
            yield result;
          }
        })(),
      };
    },
  };
}
