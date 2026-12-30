#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ParsedReleaseArgs {
  target: string;
  dryRun: boolean;
  noGit: boolean;
  push: boolean;
  help: boolean;
}

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

const compareParsedSemver = (a: string, b: string): number => {
  const ma = a.match(SEMVER_RE);
  const mb = b.match(SEMVER_RE);
  if (!ma || !mb) throw new Error(`Invalid semver comparison: "${a}" vs "${b}"`);
  for (let i = 1; i <= 3; i++) {
    const na = Number(ma[i]);
    const nb = Number(mb[i]);
    if (na !== nb) return na > nb ? 1 : -1;
  }
  const pa = ma[4] ? ma[4].split('.') : [];
  const pb = mb[4] ? mb[4].split('.') : [];
  if (!pa.length && !pb.length) return 0;
  if (!pa.length) return 1;
  if (!pb.length) return -1;
  const maxLen = Math.max(pa.length, pb.length);
  for (let i = 0; i < maxLen; i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xNum = /^\d+$/.test(x);
    const yNum = /^\d+$/.test(y);
    if (xNum && yNum) return Number(x) > Number(y) ? 1 : -1;
    if (xNum) return -1;
    if (yNum) return 1;
    return x > y ? 1 : -1;
  }
  return 0;
};

export const bumpSemver = (current: string, target: string): string => {
  const cleanCurrent = String(current || '').trim().replace(/^v/i, '');
  const match = cleanCurrent.match(SEMVER_RE);
  if (!match) {
    throw new Error(`Invalid current version in package.json: "${current}"`);
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  const cleanTarget = String(target || '').trim();

  if (cleanTarget === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (cleanTarget === 'minor') return `${major}.${minor + 1}.0`;
  if (cleanTarget === 'major') return `${major + 1}.0.0`;

  const explicit = cleanTarget.replace(/^v/i, '');
  if (!SEMVER_RE.test(explicit)) {
    throw new Error(`Invalid release target "${target}". Use patch, minor, major, or x.y.z.`);
  }
  if (compareParsedSemver(explicit, cleanCurrent) <= 0) {
    throw new Error(`Target version ${explicit} must be greater than current version ${cleanCurrent}.`);
  }
  return explicit;
};

export const parseReleaseArgs = (argv: string[]): ParsedReleaseArgs => {
  let target = '';
  let dryRun = false;
  let noGit = false;
  let push = false;
  let help = false;

  for (const arg of argv) {
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--no-git') noGit = true;
    else if (arg === '--push') push = true;
    else if (arg === '--help' || arg === '-h') help = true;
    else if (arg.startsWith('-')) throw new Error(`Unknown flag: ${arg}`);
    else if (!target) target = arg;
    else throw new Error(`Unexpected extra argument: ${arg}`);
  }

  return { target, dryRun, noGit, push, help };
};

export const updateChangelog = (
  content: string,
  version: string,
  dateIso: string,
  fallbackNotes = '- Maintenance release.',
): string => {
  const cleanVersion = version.replace(/^v/i, '');
  const releaseHeading = `## [v${cleanVersion}] - ${dateIso}`;
  const unreleasedRe = /^## \[Unreleased\][ \t]*\r?\n([\s\S]*?)(?=\r?\n## \[|$(?![\s\S]))/m;
  const match = content.match(unreleasedRe);

  if (match) {
    const rawBody = match[1].trim();
    const notes = rawBody || fallbackNotes.trim();
    const replacement = `## [Unreleased]\n\n${releaseHeading}\n\n${notes}\n`;
    return content.replace(unreleasedRe, replacement);
  }

  const headerEnd = content.indexOf('\n');
  if (content.startsWith('# ') && headerEnd >= 0) {
    const title = content.slice(0, headerEnd + 1);
    const rest = content.slice(headerEnd + 1).replace(/^\s+/, '');
    return `${title}\n## [Unreleased]\n\n${releaseHeading}\n\n${fallbackNotes.trim()}\n\n${rest}`;
  }

  return `# Changelog\n\n## [Unreleased]\n\n${releaseHeading}\n\n${fallbackNotes.trim()}\n\n${content}`;
};

const printHelp = (): void => {
  console.log(`Usage: pnpm run release -- <patch|minor|major|x.y.z> [options]

Options:
  --dry-run   Show planned changes without modifying files or git state
  --no-git    Skip git clean check, commit, tag, and push steps
  --push      Push the release commit and tag to origin after tagging
  -h, --help  Show this help message
`);
};

const runCli = (): void => {
  const args = parseReleaseArgs(process.argv.slice(2));
  if (args.help || !args.target) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }

  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pkgPath = path.join(rootDir, 'package.json');
  const changelogPath = path.join(rootDir, 'CHANGELOG.md');

  const origPkg = fs.readFileSync(pkgPath, 'utf8');
  const pkg = JSON.parse(origPkg) as { version?: string };
  const currentVersion = String(pkg.version || '').trim();
  const nextVersion = bumpSemver(currentVersion, args.target);
  const tag = `v${nextVersion}`;
  const dateIso = new Date().toISOString().slice(0, 10);

  if (!args.noGit) {
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: rootDir, encoding: 'utf8' }).trim();
    if (status) {
      throw new Error(`Working tree is not clean. Commit or stash changes first:\n${status}`);
    }
    const existingTag = execFileSync('git', ['tag', '-l', tag], { cwd: rootDir, encoding: 'utf8' }).trim();
    if (existingTag) {
      throw new Error(`Git tag ${tag} already exists.`);
    }
  }

  console.log(`Release plan: v${currentVersion} -> ${tag} (${dateIso})`);
  console.log(`  - Update package.json -> "${nextVersion}"`);
  console.log(`  - Promote CHANGELOG.md [Unreleased] -> [${tag}] - ${dateIso}`);
  console.log('  - Run pnpm run verify (typecheck + build + test)');
  if (!args.noGit) {
    console.log(`  - Commit version files & create annotated tag ${tag}`);
    if (args.push) console.log(`  - Push origin main and ${tag}`);
  }

  if (args.dryRun) {
    console.log('Dry run complete; no files or git refs were modified.');
    return;
  }

  const hasChangelog = fs.existsSync(changelogPath);
  const origChangelog = hasChangelog ? fs.readFileSync(changelogPath, 'utf8') : '';

  const nextPkg = origPkg.replace(
    /("version"\s*:\s*")[^"]+(")/,
    `$1${nextVersion}$2`,
  );
  if (nextPkg === origPkg) {
    throw new Error('Could not locate "version" field in package.json.');
  }
  const nextChangelog = updateChangelog(
    origChangelog || '# Changelog\n\n## [Unreleased]\n',
    nextVersion,
    dateIso,
  );

  try {
    fs.writeFileSync(pkgPath, nextPkg, 'utf8');
    fs.writeFileSync(changelogPath, nextChangelog, 'utf8');
    execFileSync('pnpm', ['run', 'verify'], { cwd: rootDir, stdio: 'inherit' });
  } catch (err) {
    fs.writeFileSync(pkgPath, origPkg, 'utf8');
    if (hasChangelog) fs.writeFileSync(changelogPath, origChangelog, 'utf8');
    else if (fs.existsSync(changelogPath)) fs.unlinkSync(changelogPath);
    throw err;
  }

  if (!args.noGit) {
    const filesToAdd = ['package.json', 'CHANGELOG.md'];
    execFileSync('git', ['add', ...filesToAdd], { cwd: rootDir, stdio: 'inherit' });
    execFileSync('git', ['commit', '-m', `chore(release): ${tag}`], { cwd: rootDir, stdio: 'inherit' });
    execFileSync('git', ['tag', '-a', tag, '-m', `Release ${tag}`], { cwd: rootDir, stdio: 'inherit' });
    if (args.push) {
      execFileSync('git', ['push', 'origin', 'HEAD'], { cwd: rootDir, stdio: 'inherit' });
      execFileSync('git', ['push', 'origin', tag], { cwd: rootDir, stdio: 'inherit' });
      console.log(`Published ${tag}. GitHub Actions release workflow will create the Release.`);
    } else {
      console.log(`\nCreated commit and tag ${tag}. Publish with:\n  git push origin main && git push origin ${tag}`);
    }
  } else {
    console.log(`\nUpdated files and verified ${tag} (--no-git specified; skipped commit & tag).`);
  }
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    runCli();
  } catch (err) {
    console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
