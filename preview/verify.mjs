import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectJsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      results.push(full);
    }
  }
  return results;
}

const manifestPath = path.join(rootDir, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  throw new Error('Root manifest.json is missing!');
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (!manifest.display_name || !manifest.js || !manifest.version) {
  throw new Error('manifest.json is missing required fields (display_name / js / version).');
}

const filesToCheck = [
  path.join(rootDir, manifest.js),
  ...collectJsFiles(path.join(rootDir, 'src')),
];

for (const file of filesToCheck) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

console.log(
  `[SmartPolling Verify] OK — manifest.json (v${manifest.version}) & ${filesToCheck.length} ES module files passed syntax check.`,
);
