#!/usr/bin/env node
/**
 * RepoOwl CLI Setup & Skills Installer
 *
 * Configures a repository with RepoOwl's zero-DB plugin workflows and the
 * codebase-awareness skill WITHOUT requiring the Chrome extension.
 *
 * Usage:
 *   node scripts/setup-repo.mjs [target-dir] [--with-turing]
 *   npx repoowl-setup [target-dir] [--with-turing]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const withTuring = args.includes('--with-turing');
const targetArg = args.find((a) => !a.startsWith('--'));
const targetDir = path.resolve(targetArg || process.cwd());

const CORE_FILES = [
  '.github/workflows/issue-analyze.yml',
  '.github/workflows/repoowl-analyze.yml',
  '.github/scripts/publish-issue-analysis.js',
  '.github/scripts/codebase-awareness.js',
  '.github/scripts/analyze-pr.js',
  '.agents/skills/codebase-awareness/SKILL.md',
  'repoowl.json',
];

const TURING_FILES = ['.github/workflows/turing-plugin.yml'];

const filesToCopy = withTuring ? [...CORE_FILES, ...TURING_FILES] : CORE_FILES;

console.log(`🦉 RepoOwl Setup — installing ${filesToCopy.length} file(s) into ${targetDir}`);

for (const rel of filesToCopy) {
  const src = path.join(repoRoot, rel);
  const dest = path.join(targetDir, rel);
  if (!fs.existsSync(src)) {
    console.warn(`  ⚠️ Skipping missing source file: ${rel}`);
    continue;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  console.log(`  ✓ Installed ${rel}`);
}

console.log('\n✅ RepoOwl agent workflows and skills installed!');
console.log('Next steps:');
console.log('  1. Commit and push the added .github/ and .agents/ files.');
console.log('  2. Add repository secret GROQ_API_KEY (used by codebase-awareness skill & fallback dedup).');
if (withTuring) {
  console.log('  3. Set repository variable/secret TURING_BACKEND_URL to activate the Turing-agent plugin bridge.');
}
