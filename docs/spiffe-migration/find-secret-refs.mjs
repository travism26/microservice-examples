#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const YAML = /\.ya?ml$/;

// Each pattern matches the name of a secret, never its value, so the output is safe to commit.
const RULES = [
  { id: 'secret-object', re: /kind:\s*Secret\b/ },
  { id: 'secret-key-ref', re: /\bsecretKeyRef\b/ },
  { id: 'secret-field', re: /\b(?:secretName|secretVolumes|imagePullSecrets|secretResourceNames|license_secret)\b|^\s*(?:-\s*)?secret:\s*$/ },
  { id: 'secret-name', re: /\b[\w-]+-secret\b/ },
  { id: 'secret-key', re: /\bkey:\s*(?:password|username)\b/ },
  { id: 'secret-rbac', re: /^\s*-\s*secrets\s*$/ },
  { id: 'secret-mount', re: /\/(?:var\/run|etc)\/secrets\/[\w./-]+/ },
  { id: 'create-secret', re: /\bkubectl create secret \S+ \S+/ },
  { id: 'env-name', re: /\b[A-Z][A-Z0-9_]*_(?:KEY|PASSWORD|SECRET|TOKEN|USER|USERNAME)\b/ },
  { id: 'password', re: /\b\w*password(?=["']?\s*[:=]\s*\S)/i },
  { id: 'password', re: /\b\w*password(?=:\s*$)/i, files: YAML },
  { id: 'username', re: /\b(?:\w+_user|username)(?=\s*[:=]\s*\S)/i, files: YAML },
  { id: 'token', re: /\btoken(?="?\s*:)|\bserviceAccountToken\b/i, files: YAML },
  { id: 'broker-auth', re: /\bscram-sha-\d+\b|\bsasl\b/i },
  { id: 'base64-literal', re: /\|\s*base64\b/ },
  { id: 'key-file', re: /\btls\.(?:key|crt)\b/ },
  { id: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { id: 'uri-credentials', re: /\b[a-z][a-z0-9+]*:\/\/(?=[^/\s:@]+:[^/\s@]+@)/ },
];

const SKIP = /(^|\/)(package-lock\.json|\.DS_Store)$|(^|\/)(node_modules|\.next)[^/]*\/|^docs\/spiffe-migration\//;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const root = git('rev-parse', '--show-toplevel').trimEnd();

function scan(listArgs) {
  const files = git('-C', root, 'ls-files', '-z', ...listArgs).split('\0').filter((f) => f && !SKIP.test(f)).sort();
  return files.flatMap((file) => {
    const text = readFileSync(join(root, file), 'utf8');
    if (text.includes('\0')) return [];
    return text.split('\n').flatMap((source, index) => {
      const found = RULES.filter((rule) => !rule.files || rule.files.test(file)).flatMap((rule) => {
        const match = source.match(rule.re);
        return match ? [`${rule.id}=${match[0].trim()}`] : [];
      });
      return found.length ? [{ at: `${file}:${index + 1}`, found: [...new Set(found)].join('; ') }] : [];
    });
  });
}

function readMap() {
  const inventory = readFileSync(join(root, 'docs/spiffe-migration/inventory.md'), 'utf8');
  const block = inventory.match(/```check-map\n([\s\S]*?)```/)[1];
  const map = new Map();
  for (const entry of block.trim().split('\n')) {
    const [, id, file, ranges] = entry.match(/^(\S+)\s+(.+):([\d,-]+)$/);
    if (!inventory.includes(`| ${id} |`)) throw new Error(`${id} is in the map but has no table row`);
    for (const range of ranges.split(',')) {
      const [first, last = first] = range.split('-').map(Number);
      for (let line = first; line <= last; line++) map.set(`${file}:${line}`, id);
    }
  }
  return map;
}

const mode = process.argv[2];
if (mode === '--check') {
  const refs = new Set(scan([]).map((ref) => ref.at));
  const map = readMap();
  const unmapped = [...refs].filter((at) => !map.has(at));
  const stale = [...map.keys()].filter((at) => !refs.has(at));
  for (const at of unmapped) console.log(`unmapped  ${at}`);
  for (const at of stale) console.log(`stale     ${at}`);
  console.log(`${refs.size} references, ${unmapped.length} unmapped, ${stale.length} stale`);
  process.exitCode = unmapped.length || stale.length ? 1 : 0;
} else {
  for (const ref of scan(mode === '--local' ? ['--others'] : [])) console.log(`${ref.at}\t${ref.found}`);
}
