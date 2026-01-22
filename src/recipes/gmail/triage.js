/**
 * Email Triage Recipe - Classify inbox into actionable buckets
 *
 * @example
 * import { emailTriage } from 'lobster/recipes/gmail';
 *
 * const result = await emailTriage({ query: 'newer_than:1d' }).run();
 * console.log(result.output[0].buckets);
 * // { needs_reply: [...], needs_action: [...], fyi: [...] }
 */

import { Lobster } from '../../sdk/index.js';
import { gmailSearch } from './stages/search.js';

/**
 * Classify an email into a bucket based on content
 * @param {Object} email
 * @returns {{ bucket: string, reason: string }}
 */
function classifyEmail(email) {
  const subject = String(email.subject ?? email.Subject ?? '');
  const snippet = String(email.snippet ?? email.Snippet ?? '');
  const text = `${subject} ${snippet}`.toLowerCase();

  if (/(unsubscribe|newsletter|promo|sale|discount)/.test(text)) {
    return { bucket: 'fyi', reason: 'newsletter/promo-ish' };
  }
  if (/(invoice|receipt|payment|charged|billing)/.test(text)) {
    return { bucket: 'needs_action', reason: 'finance keyword' };
  }
  if (/(asap|urgent|action required|deadline|due)/.test(text)) {
    return { bucket: 'needs_action', reason: 'urgency keyword' };
  }
  if (/[?]/.test(text)) {
    return { bucket: 'needs_reply', reason: 'question mark' };
  }
  return { bucket: 'fyi', reason: 'default' };
}

/**
 * Normalize string value
 * @param {any} v
 * @returns {string}
 */
function normalizeString(v) {
  if (v === null || v === undefined) return '';
  return String(v);
}

/**
 * Parse email address from a "Name <email>" string
 * @param {any} from
 * @returns {string}
 */
function parseEmailAddress(from) {
  const s = String(from ?? '').trim();
  const m = s.match(/<([^>]+)>/);
  return (m ? m[1] : s).trim();
}

/**
 * Create an email triage workflow
 *
 * @param {Object} [options]
 * @param {string} [options.query='newer_than:1d'] - Gmail search query
 * @param {number} [options.max=20] - Maximum emails to fetch
 * @param {string} [options.account] - Gmail account to use
 * @returns {Lobster} Lobster workflow instance
 */
export function emailTriage(options = {}) {
  const { query = 'newer_than:1d', max = 20, account } = options;

  const workflow = new Lobster()
    .pipe(gmailSearch({ query, max, account }))
    .pipe((emails) => {
      // Classify and normalize emails
      const items = emails.map((raw) => {
        const subject = normalizeString(raw.subject ?? raw.Subject);
        const from = normalizeString(raw.from ?? raw.From);
        const snippet = normalizeString(raw.snippet ?? raw.Snippet);
        const classification = classifyEmail({ subject, snippet });

        return {
          id: raw.id ?? raw.Id,
          threadId: raw.threadId ?? raw.ThreadId,
          from,
          fromEmail: parseEmailAddress(from),
          subject,
          snippet,
          date: raw.date ?? raw.Date,
          bucket: classification.bucket,
          reason: classification.reason,
          raw,
        };
      });

      // Group into buckets
      const buckets = {
        needs_reply: items.filter((x) => x.bucket === 'needs_reply'),
        needs_action: items.filter((x) => x.bucket === 'needs_action'),
        fyi: items.filter((x) => x.bucket === 'fyi'),
      };

      return [{
        kind: 'email.triage',
        query,
        max,
        summary: {
          total: items.length,
          needs_reply: buckets.needs_reply.length,
          needs_action: buckets.needs_action.length,
          fyi: buckets.fyi.length,
        },
        items,
        buckets,
      }];
    })
    .meta({
      name: 'email.triage',
      description: 'Triage recent Gmail messages into actionable buckets',
      requires: ['gog'],
      args: {
        query: { type: 'string', default: 'newer_than:1d', description: 'Gmail search query' },
        max: { type: 'number', default: 20, description: 'Maximum emails to fetch' },
        account: { type: 'string', description: 'Gmail account to use' },
      },
      examples: [
        { args: { query: 'newer_than:1d', max: 20 }, description: 'Daily inbox triage' },
        { args: { query: 'is:unread newer_than:7d' }, description: 'Unread emails from past week' },
      ],
    });

  return workflow;
}

// Attach metadata for registry
emailTriage.meta = {
  name: 'email.triage',
  description: 'Triage recent Gmail messages into actionable buckets',
  requires: ['gog'],
  args: {
    query: { type: 'string', default: 'newer_than:1d', description: 'Gmail search query' },
    max: { type: 'number', default: 20, description: 'Maximum emails to fetch' },
    account: { type: 'string', description: 'Gmail account to use' },
  },
  examples: [
    { args: { query: 'newer_than:1d', max: 20 }, description: 'Daily inbox triage' },
  ],
};
