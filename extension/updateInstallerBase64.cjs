const fs = require('fs');
const path = require('path');

const pairs = [
  ['WORKFLOW_YAML_B64', '../.github/workflows/repoowl-analyze.yml'],
  ['SCRIPT_JS_B64', '../.github/scripts/analyze-pr.js'],
  ['ISSUE_WORKFLOW_YAML_B64', '../.github/workflows/issue-analyze.yml'],
  ['PUBLISH_SCRIPT_JS_B64', '../.github/scripts/publish-issue-analysis.js'],
  ['CODEBASE_AWARENESS_JS_B64', '../.github/scripts/codebase-awareness.js'],
  ['CODEBASE_AWARENESS_SKILL_B64', '../.agents/skills/codebase-awareness/SKILL.md'],
  ['TURING_WORKFLOW_YAML_B64', '../.github/workflows/turing-plugin.yml'],
  ['WELCOME_WORKFLOW_YAML_B64', '../.github/workflows/welcome.yml'],
  ['ISSUE_ASSIGNMENT_WORKFLOW_YAML_B64', '../.github/workflows/issue-assignment.yml'],
  ['AUTO_LABEL_WORKFLOW_YAML_B64', '../.github/workflows/auto-label.yml'],
  ['PR_MERGED_WORKFLOW_YAML_B64', '../.github/workflows/pr-merged.yml'],
  ['STALE_WORKFLOW_YAML_B64', '../.github/workflows/stale.yml'],
  ['LABELER_YML_B64', '../.github/labeler.yml'],
];

const installerPath = path.join(__dirname, 'src/background/githubInstaller.js');
let installerContent = fs.readFileSync(installerPath, 'utf8');

for (const [constName, relPath] of pairs) {
  const content = fs.readFileSync(path.join(__dirname, relPath), 'utf8');
  const base64 = Buffer.from(content).toString('base64');
  const re = new RegExp(`const ${constName} = ".*";`);
  if (!re.test(installerContent)) {
    throw new Error(`Constant ${constName} not found in githubInstaller.js`);
  }
  installerContent = installerContent.replace(re, `const ${constName} = "${base64}";`);
}

fs.writeFileSync(installerPath, installerContent);
console.log('Successfully updated githubInstaller.js with latest base64 plugin workflows & scripts.');
