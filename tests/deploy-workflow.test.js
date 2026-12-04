import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const workflow = readFileSync(new URL('../.github/workflows/deploy-pages.yml', import.meta.url), 'utf8');
const installStep = workflow.match(/- name: Install dependencies([\s\S]*?)(?=\n\s+- name:|$)/)?.[1] || '';

test('Pages dependency installation skips only the unnecessary CUDA download', () => {
  assert.match(installStep, /ONNXRUNTIME_NODE_INSTALL_CUDA:\s*skip\b/);
  assert.match(installStep, /run:\s*npm ci\b/);
  assert.doesNotMatch(installStep, /--ignore-scripts/);
});

test('the locked ONNX installer exits without downloading CUDA on simulated Linux x64', () => {
  const configuredValue = installStep.match(/ONNXRUNTIME_NODE_INSTALL_CUDA:\s*(\S+)/)?.[1];
  const result = spawnSync(process.execPath, ['-e', `
    const os = require('node:os');
    os.platform = () => 'linux';
    os.arch = () => 'x64';
    const https = require('node:https');
    https.get = () => { throw new Error('Unexpected CUDA download'); };
    require('./node_modules/onnxruntime-node/script/install.js');
  `], {
    cwd: root,
    env: { ...process.env, ONNXRUNTIME_NODE_INSTALL_CUDA: configuredValue },
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(result.status, 0, result.error?.message || result.stderr);
  assert.doesNotMatch(result.stdout, /Downloading/);
});
