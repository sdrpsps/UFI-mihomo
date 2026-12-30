import assert from 'node:assert/strict';
import test from 'node:test';
import { bumpSemver, parseReleaseArgs, updateChangelog } from '../scripts/release.ts';

test('bumpSemver handles patch, minor, major, explicit versions & rejects downgrades', () => {
  assert.equal(bumpSemver('1.0.0', 'patch'), '1.0.1');
  assert.equal(bumpSemver('1.0.3', 'minor'), '1.1.0');
  assert.equal(bumpSemver('1.4.2', 'major'), '2.0.0');
  assert.equal(bumpSemver('1.0.0', 'v1.2.3'), '1.2.3');
  assert.equal(bumpSemver('1.0.0', '1.0.1-beta.1'), '1.0.1-beta.1');
  assert.throws(() => bumpSemver('1.2.0', '1.2.0'), /greater than/);
  assert.throws(() => bumpSemver('1.2.0', '1.1.9'), /greater than/);
  assert.throws(() => bumpSemver('1.0.0', 'invalid'), /Invalid release target/);
});

test('parseReleaseArgs parses flags and target', () => {
  assert.deepEqual(parseReleaseArgs(['minor', '--dry-run', '--no-git']), {
    target: 'minor',
    dryRun: true,
    noGit: true,
    push: false,
    help: false,
  });
  assert.deepEqual(parseReleaseArgs(['--help']), {
    target: '',
    dryRun: false,
    noGit: false,
    push: false,
    help: true,
  });
  assert.throws(() => parseReleaseArgs(['minor', '--unknown']), /Unknown flag/);
});

test('updateChangelog promotes [Unreleased] entries and keeps empty [Unreleased] section', () => {
  const sample = [
    '# Changelog',
    '',
    '## [Unreleased]',
    '',
    '- Added self-updating loader.',
    '- Added release script.',
    '',
    '## [v1.0.0] - 2026-12-30',
    '',
    '- Initial release.',
    '',
  ].join('\n');

  const updated = updateChangelog(sample, '1.1.0', '2026-12-31');
  assert.match(updated, /## \[Unreleased\]\n\n## \[v1\.1\.0\] - 2026-12-31\n\n- Added self-updating loader\.\n- Added release script\.\n\n## \[v1\.0\.0\] - 2026-12-30/);

  const emptyUnreleased = '# Changelog\n\n## [Unreleased]\n\n## [v1.0.0] - 2026-12-30\n\n- Initial.\n';
  const updatedFallback = updateChangelog(emptyUnreleased, '1.0.1', '2026-12-31');
  assert.match(updatedFallback, /## \[v1\.0\.1\] - 2026-12-31\n\n- Maintenance release\./);
});
