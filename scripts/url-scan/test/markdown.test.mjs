import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildProgressComment } from '../lib/progress-comment.mjs';
import { escapeMarkdown } from '../lib/markdown.mjs';

test('escapes Markdown syntax and flattens newlines', () => {
  assert.equal(escapeMarkdown('url|x\n> **spoof**'), 'url\\|x \\> \\*\\*spoof\\*\\*');
});

test('escapes untrusted data in progress comments', () => {
  const comment = buildProgressComment({
    total: 1,
    done: [],
    current: {
      url: 'https://bad.example/a|b',
      occurrences: [{ file: 'file|name\n|forged', line: 2 }],
    },
    pending: [],
  });

  assert.ok(comment.includes(escapeMarkdown('https://bad.example/a|b')));
  assert.match(comment, /file\\\|name \\\|forged:2/);
  assert.doesNotMatch(comment, /\n\|forged/);
});

test('escapes untrusted data in final report comments', () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'url-scan-report-'));
  const reportPath = fileURLToPath(new URL('../report.mjs', import.meta.url));
  const extracted = {
    unique_count: 2,
    overflow: ['https://overflow.example/a|b'],
    allowlisted: [],
  };
  const scan = {
    results: [
      {
        url: 'https://bad.example/a|b',
        reportLink: 'https://www.virustotal.com/gui/url/safe',
        verdict: 'not_scanned',
        reason: 'failed | **spoof**',
        occurrences: [{ file: 'file|name\n|forged', line: 3 }],
        engines: [],
      },
      {
        url: 'https://malicious.example',
        reportLink: 'https://www.virustotal.com/gui/url/also-safe',
        verdict: 'malicious',
        malicious: 2,
        suspicious: 0,
        occurrences: [],
        engines: ['engine | **spoof**'],
      },
    ],
  };

  try {
    writeFileSync(path.join(dataDir, 'extracted.json'), JSON.stringify(extracted));
    writeFileSync(path.join(dataDir, 'scan-results.json'), JSON.stringify(scan));

    const result = spawnSync(process.execPath, [reportPath], {
      encoding: 'utf8',
      env: { ...process.env, URL_SCAN_DATA_DIR: dataDir, URL_SCAN_DRY_RUN: '1' },
    });

    assert.equal(result.status, 1);
    assert.ok(result.stdout.includes(escapeMarkdown('https://bad.example/a|b')));
    assert.ok(result.stdout.includes(escapeMarkdown('failed | **spoof**')));
    assert.ok(result.stdout.includes(escapeMarkdown('file|name\n|forged:3')));
    assert.ok(result.stdout.includes(escapeMarkdown('https://overflow.example/a|b')));
    assert.ok(result.stdout.includes(escapeMarkdown('engine | **spoof**')));
    assert.doesNotMatch(result.stdout, /\n\|forged/);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
