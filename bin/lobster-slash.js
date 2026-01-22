#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const argv = process.argv.slice(2);

async function main() {
  const options = parseOptions(argv);

  if (options.help) {
    process.stdout.write(helpText());
    return;
  }

  let text = options.text;
  if (!text) {
    text = options.positional.join(' ').trim();
  }

  if (!text) {
    throw new Error('No slash input provided. Pass --text or arguments.');
  }

  const request = parseSlashInput(text);

  if (request.type === 'help') {
    process.stdout.write(helpText());
    return;
  }

  const slashName = options.slashName ?? '/lobster';
  const envelope = await runRequest(request);
  const output = formatEnvelope({ envelope, request, format: options.format, slashName });
  process.stdout.write(output);
  if (!output.endsWith('\n')) process.stdout.write('\n');
}

function parseOptions(args) {
  const opts = { positional: [] };
  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (tok === '--help' || tok === '-h') {
      opts.help = true;
      continue;
    }
    if (tok === '--slash-name') {
      opts.slashName = args[i + 1];
      i++;
      continue;
    }
    if (tok.startsWith('--slash-name=')) {
      opts.slashName = tok.slice('--slash-name='.length);
      continue;
    }
    if (tok === '--text') {
      opts.text = args[i + 1] ?? '';
      i++;
      continue;
    }
    if (tok.startsWith('--text=')) {
      opts.text = tok.slice('--text='.length);
      continue;
    }
    if (tok === '--format') {
      opts.format = args[i + 1];
      i++;
      continue;
    }
    if (tok.startsWith('--format=')) {
      opts.format = tok.slice('--format='.length);
      continue;
    }
    if (tok === '--json') {
      opts.format = 'json';
      continue;
    }
    if (tok === '--') {
      opts.positional.push(...args.slice(i + 1));
      break;
    }
    opts.positional.push(tok);
  }

  return opts;
}

function parseSlashInput(text) {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Slash input is empty.');

  const lower = trimmed.toLowerCase();
  if (lower === 'help' || lower === '/help' || lower === 'usage') {
    return { type: 'help' };
  }

  if (lower === 'list' || lower === 'workflows' || lower === 'workflow list') {
    return { type: 'list' };
  }

  if (lower.startsWith('resume')) {
    const tokens = tokenize(trimmed);
    if (tokens.length < 2) throw new Error('resume requires a token.');
    const token = tokens[1];
    let decision = null;
    for (let i = 2; i < tokens.length; i++) {
      const part = tokens[i];
      const eq = part.indexOf('=');
      if (eq !== -1) {
        const key = part.slice(0, eq).toLowerCase();
        const value = part.slice(eq + 1);
        if (key === 'approve' || key === 'decision') {
          decision = parseDecision(value);
          break;
        }
      } else {
        decision = parseDecision(part);
      }
    }
    if (decision === null) throw new Error('resume requires approve=yes|no');
    return { type: 'resume', token, approved: decision };
  }

  if (lower.startsWith('workflow') || lower.startsWith('wf ')) {
    const tokens = tokenize(trimmed);
    if (tokens.length < 2) throw new Error('workflow requires a name.');
    const name = tokens[1];
    const argTokens = tokens.slice(2);
    const args = parseWorkflowArgs(argTokens);
    return { type: 'workflow', name, args };
  }

  if (lower.startsWith('run ')) {
    return { type: 'pipeline', pipeline: trimmed.slice(trimmed.indexOf(' ') + 1).trim() };
  }

  if (lower.startsWith('pipeline ')) {
    return { type: 'pipeline', pipeline: trimmed.slice(trimmed.indexOf(' ') + 1).trim() };
  }

  return { type: 'pipeline', pipeline: trimmed };
}

function tokenize(input) {
  const tokens = [];
  let current = '';
  let quote = null;
  let escape = false;

  const push = () => {
    if (current.length > 0) tokens.push(current);
    current = '';
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (escape) {
      current += ch;
      escape = false;
      continue;
    }

    if (ch === '\\') {
      if (quote) {
        escape = true;
        continue;
      }
    }

    if (quote) {
      if (ch === quote) {
        quote = null;
        continue;
      }
      current += ch;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (isWhitespace(ch)) {
      push();
      continue;
    }

    current += ch;
  }

  if (quote) throw new Error('Unclosed quote in slash input.');
  push();
  return tokens;
}

function isWhitespace(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function parseDecision(value) {
  const normalized = String(value).trim().toLowerCase();
  if (!normalized) return null;
  if (['y', 'yes', 'approve', 'approved'].includes(normalized)) return true;
  if (['n', 'no', 'reject', 'denied'].includes(normalized)) return false;
  return null;
}

function parseWorkflowArgs(tokens) {
  const args = {};
  for (const tok of tokens) {
    if (!tok) continue;
    let sep = tok.indexOf('=');
    if (sep === -1) sep = tok.indexOf(':');
    if (sep === -1) {
      args[tok] = true;
      continue;
    }
    const key = tok.slice(0, sep);
    const raw = tok.slice(sep + 1);
    if (!key) continue;
    if (key === 'args-json' || key === 'args_json') {
      try {
        const parsed = JSON.parse(raw);
        Object.assign(args, parsed);
      } catch (err) {
        throw new Error('args-json must be valid JSON');
      }
      continue;
    }
    args[key] = autoParseValue(raw);
  }
  return args;
}

function autoParseValue(value) {
  const trimmed = String(value).trim();
  if (!trimmed.length) return '';
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (!Number.isNaN(Number(trimmed)) && /^-?\d+(\.\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      // fall through
    }
  }
  return trimmed;
}

async function runRequest(request) {
  switch (request.type) {
    case 'workflow': {
      const argsJson = JSON.stringify(request.args ?? {});
      const pipeline = `workflows.run --name ${request.name} --args-json ${quote(argsJson)}`;
      return runLobsterPipeline(pipeline);
    }
    case 'list': {
      return runLobsterPipeline('workflows.list');
    }
    case 'resume': {
      return runLobster(['resume', '--token', request.token, '--approve', request.approved ? 'yes' : 'no']);
    }
    case 'pipeline':
    default:
      return runLobsterPipeline(request.pipeline);
  }
}

async function runLobsterPipeline(pipeline) {
  return runLobster(['run', '--mode', 'tool', pipeline]);
}

async function runLobster(args) {
  const binPath = resolveLobsterBin();
  const child = spawn(process.execPath, [binPath, ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  let stdout = '';
  let stderr = '';

  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString();
  });

  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const exitCode = await new Promise((resolve) => {
    child.on('close', resolve);
  });

  if (exitCode !== 0) {
    throw new Error(stderr.trim() || stdout.trim() || `lobster exited with code ${exitCode}`);
  }

  try {
    return JSON.parse(stdout);
  } catch (err) {
    throw new Error(`lobster returned invalid JSON: ${err?.message ?? err}`);
  }
}

function resolveLobsterBin() {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, 'lobster.js');
}

function quote(value) {
  const str = String(value);
  const escaped = str.replace(/'/g, "\\'");
  return `'${escaped}'`;
}

function formatEnvelope({ envelope, request, format, slashName }) {
  if (format === 'json') {
    return JSON.stringify(envelope, null, 2) + '\n';
  }

  if (!envelope || typeof envelope !== 'object') {
    return '❌ Invalid response from Lobster.\n';
  }

  if (envelope.ok === false) {
    const type = envelope.error?.type ?? 'error';
    const msg = envelope.error?.message ?? 'Unknown error';
    return `❌ Lobster ${type}: ${msg}\n`;
  }

  if (envelope.status === 'needs_approval') {
    const approval = envelope.requiresApproval;
    const prompt = approval?.prompt ?? 'Approval required';
    const resumeToken = approval?.resumeToken ?? 'UNKNOWN';
    const preview = formatItems(approval?.items ?? []);
    const command = `${slashName} resume ${resumeToken} approve=yes`;
    const rejectCommand = `${slashName} resume ${resumeToken} approve=no`;
    return [
      '🦞 Lobster paused for approval.',
      `Prompt: ${prompt}`,
      'Preview:',
      indent(preview),
      '—',
      'Approve:',
      `  ${command}`,
      'Reject:',
      `  ${rejectCommand}`,
    ].join('\n') + '\n';
  }

  if (envelope.status === 'cancelled') {
    return '⚠️ Lobster run was cancelled.\n';
  }

  const itemsText = formatItems(envelope.output ?? []);
  if (!itemsText.trim()) {
    return '✅ Lobster completed (no output).\n';
  }
  const header = request.type === 'list' ? '📚 Workflows:' : '✅ Lobster completed:';
  return `${header}\n${indent(itemsText)}\n`;
}

function formatItems(items) {
  if (!items || !items.length) {
    return '∅ (no items)';
  }
  const limit = 5;
  const lines = [];
  for (let i = 0; i < items.length; i++) {
    if (i >= limit) {
      lines.push(`… ${items.length - limit} more item(s)`);
      break;
    }
    const rendered = renderValue(items[i]);
    lines.push(`${i + 1}. ${rendered}`);
  }
  return lines.join('\n');
}

function renderValue(value) {
  if (value === null) return 'null';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function indent(text) {
  return text
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n');
}

function helpText() {
  return `lobster-slash — bridge Lobster workflows to slash commands\n\n` +
    `Usage:\n` +
    `  lobster-slash --text "workflow email.triage max=10"\n` +
    `  lobster-slash workflow email.triage query="newer_than:1d"\n` +
    `  lobster-slash resume <token> approve=yes\n` +
    `  lobster-slash run "exec --json --shell 'echo [1]' | json"\n\n` +
    `Slash syntax:\n` +
    `  workflow <name> key=value ...   Run a named workflow (maps to workflows.run).\n` +
    `  resume <token> approve=yes|no   Resume a halted run.\n` +
    `  list                            List packaged workflows.\n` +
    `  (anything else)                 Treated as a pipeline string.\n\n` +
    `Flags:\n` +
    `  --slash-name </lobster>                           Override slash command name in hints.\n` +
    `  --text "..."                                      Provide raw input instead of args.\n` +
    `  --json                                            Emit raw Lobster JSON envelope.\n`;
}

main().catch((err) => {
  process.stderr.write(`Error: ${err?.message ?? err}\n`);
  process.exitCode = 1;
});
