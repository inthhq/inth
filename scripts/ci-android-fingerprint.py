#!/usr/bin/env python3
"""Fingerprint what each Android emulator suite depends on, so CI can skip a
suite whose inputs have not changed since it last passed.

  ci-android-fingerprint.py                 # print native=<hash> and apps=<hash>
  ci-android-fingerprint.py --check WORKFLOW

A fingerprint hashes git's object id for every file under the suite's input
paths at HEAD, except files that match EXCLUDE, so it changes exactly when one of
those files does. Listing too much only costs a rerun; listing too little lets a
stale pass hide a regression, so when in doubt, add the path. --check fails if
the workflow's pull_request path filter misses any input, or if its "!"
patterns differ from EXCLUDE, because a PR that changes only that path would
then never run the suite.
"""
from __future__ import annotations

import hashlib
import re
import subprocess
import sys
from pathlib import Path

# CI itself: changing how a suite runs must run it again.
COMMON = [
    '.github/workflows/android-emulator.yml',
    '.github/actions/free-runner-disk',
    'scripts/ci-android-emulator.sh',
    'scripts/ci-android-fingerprint.py',
    'scripts/ci-android-instrument.py',
    'scripts/ci-android-toolchain.sh',
]

SUITES = {
    # The kernel suite and the native consent demo, built by packages/android.
    'native': [
        'packages/android',
        'packages/native-protocol',
        'examples/native',
        'scripts/vendor_capture.py',
    ],
    # The Expo cells, which also copy the bare RN fixture's sources. The app
    # imports @inth/sdk, which packages/sdk/sdk assembles from the parts in
    # packages/sdk/shared/sdk-parts.ts and from @inth/policy-packs. The policy
    # export reaches into the CLI's vendored mobile exporter.
    'apps': [
        'packages/sdk/sdk',
        'packages/sdk/shared',
        'packages/sdk/browser',
        'packages/sdk/core',
        'packages/sdk/dev-tools',
        'packages/sdk/iab',
        'packages/sdk/schema',
        'packages/sdk/translations',
        'packages/sdk/ui',
        'packages/react-native',
        'packages/android',
        'packages/native-protocol',
        'packages/policy-packs',
        'packages/cli/vendor/c15t-mobile',
        'packages/cli/src/native/mobile',
        'internals/fixtures/react-native-bare',
        'internals/fixtures/expo-dev',
        # The fixture backend serves the consent demo's init answers.
        'examples/native/consent-demo/android/src/main/assets',
        'examples/native/consent-demo/fixtures',
        'internals/typescript-config',
        'internals/vitest-config',
        # Root scripts the package builds run, and what they import.
        'scripts/docs-origin.ts',
        'scripts/generate-package-docs.ts',
        'scripts/manifest-utils.ts',
        'scripts/normalize-dist-types.mjs',
        'scripts/package-doc-entry-points.ts',
        'scripts/package-skill.ts',
        'scripts/prune-dist-types.ts',
        'scripts/rewrite-package-doc-links.ts',
        'scripts/sync-vendored-apple.ts',
        'scripts/sync-vendored-core.ts',
        'scripts/verify-package-artifacts.ts',
        'scripts/export-mobile-e2e-policy.ts',
        'scripts/export-mobile-policy.ts',
        'scripts/mobile-compatibility.json',
        'scripts/vendor_capture.py',
        '.github/actions/setup-sdk',
        '.node-version',
        'package.json',
        'patches',
        'pnpm-lock.yaml',
        'pnpm-workspace.yaml',
        'turbo.json',
    ],
}

# Files under an input path that no Android build reads: the iOS sources that
# packages/react-native and the consent demo carry, prose, the web SDK's
# stylesheets, and JavaScript tests.
# A pull request that changes only these files does not start the workflow, so
# the pull_request filter must end with exactly these patterns, each after "!".
# Kotlin tests are not excluded: they are the instrumented suites.
EXCLUDE = [
    'packages/react-native/vendor/**',
    'packages/react-native/ios/**',
    'packages/react-native/*.podspec',
    'packages/react-native/Package.swift',
    'examples/native/consent-demo/ios/**',
    '**/*.md',
    '**/*.css',
    '**/__tests__/**',
    '**/*.test.ts',
    '**/*.test.tsx',
]


def glob_regex(pattern: str) -> re.Pattern[str]:
    """GitHub's path filter glob: ** crosses folders, * and ? do not."""
    out = ''
    i = 0
    while i < len(pattern):
        if pattern.startswith('**/', i):
            out, i = out + '(?:.*/)?', i + 3
        elif pattern.startswith('**', i):
            out, i = out + '.*', i + 2
        elif pattern[i] == '*':
            out, i = out + '[^/]*', i + 1
        elif pattern[i] == '?':
            out, i = out + '[^/]', i + 1
        else:
            out, i = out + re.escape(pattern[i]), i + 1
    return re.compile(out + r'\Z')


EXCLUDED = [glob_regex(pattern) for pattern in EXCLUDE]


def excluded(path: str) -> bool:
    return any(pattern.match(path) for pattern in EXCLUDED)


def fingerprint(paths: list[str]) -> str:
    """Hash the requested paths and git's entry for each input file at HEAD."""
    wanted = sorted(set(paths + COMMON))
    listing = subprocess.run(['git', 'ls-tree', '-r', 'HEAD', '--', *wanted],
                             capture_output=True, text=True, check=True).stdout
    entries = [line for line in listing.splitlines() if not excluded(line.split('\t', 1)[1])]
    digest = hashlib.sha256()
    digest.update('\n'.join(wanted + EXCLUDE).encode())
    digest.update('\n'.join(entries).encode())
    return digest.hexdigest()


def pull_request_paths(workflow: Path) -> list[str]:
    """The pull_request paths filter, read without a YAML parser."""
    block = re.search(r'^  pull_request:\n(?:    #.*\n)*    paths:\n((?:      - .*\n|      #.*\n|[ \t]*\n)+)',
                      workflow.read_text(), re.MULTILINE)
    if not block:
        raise SystemExit(f'No pull_request paths filter in {workflow}')
    return [line.split('- ', 1)[1].strip().strip('"\'') for line in block[1].splitlines() if line.strip().startswith('- ')]


def covered(path: str, filters: list[str]) -> bool:
    for pattern in filters:
        if pattern.startswith('!'):
            continue
        if pattern in (path, f'{path}/**'):
            return True
        if pattern.endswith('/**') and f'{path}/'.startswith(pattern[:-2]):
            return True
    return False


def main() -> None:
    if len(sys.argv) == 3 and sys.argv[1] == '--check':
        filters = pull_request_paths(Path(sys.argv[2]))
        missing = sorted({path for paths in SUITES.values() for path in paths + COMMON if not covered(path, filters)})
        if missing:
            raise SystemExit('The pull_request paths filter misses suite inputs: ' + ', '.join(missing))
        negated = [pattern[1:] for pattern in filters if pattern.startswith('!')]
        if negated != EXCLUDE or not all(pattern.startswith('!') for pattern in filters[-len(EXCLUDE):]):
            raise SystemExit('The pull_request paths filter must end with EXCLUDE, each pattern after "!": '
                             + ', '.join(f'!{pattern}' for pattern in EXCLUDE))
        print('The pull_request paths filter covers every suite input.')
        return
    for suite, paths in SUITES.items():
        print(f'{suite}={fingerprint(paths)}')


if __name__ == '__main__':
    main()
