#!/usr/bin/env python3
"""Fingerprint what each Android emulator suite depends on, so CI can skip a
suite whose inputs have not changed since it last passed.

  ci-android-fingerprint.py                 # print kernel, demo and apps hashes
  ci-android-fingerprint.py --check WORKFLOW

Each fingerprint hashes the Git tree entries for its suite's inputs. When in
doubt, include the path. A missing input can hide a regression. --check fails
if the workflow's pull_request path filter misses any input or its "!" patterns
differ from EXCLUDE.
"""
from __future__ import annotations

import hashlib
import re
import subprocess
import sys
from pathlib import Path

# Gradle configures the demo project even when assembling only the library.
# Its publishing plugin also copies the root licenses into Android resources.
COMMON = [
    'LICENSE',
    'NOTICE',
    'examples/native/consent-demo/android/build.gradle.kts',
    'packages/android',
    'packages/native-protocol',
    '.github/workflows/android-emulator.yml',
    '.github/actions/android-emulator',
    '.github/actions/free-runner-disk',
    'scripts/ci-android-emulator.sh',
    'scripts/ci-android-fingerprint.py',
    'scripts/ci-android-instrument.py',
    'scripts/ci-android-reuse.py',
    'scripts/ci-android-toolchain.sh',
]

SUITES = {
    'kernel': [],
    'demo': [
        'examples/native',
        'scripts/vendor_capture.py',
    ],
    # The Expo cells, which also copy the bare RN fixture's sources. The app
    # imports @inth/sdk, which packages/sdk/sdk assembles from the parts in
    # packages/sdk/shared/sdk-parts.ts and from @inth/policies. The policy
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
        'packages/policies',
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

# The kernel APK uses inth-android and inth-core. Only the demo needs the
# Compose UI, and only the kernel needs the library's instrumentation tests.
# Keep all Gradle inputs in both fingerprints and all Android sources in Expo.
EXCLUDED_PREFIXES = {
    'kernel': ('packages/android/inth-consent-ui/src/',),
    'demo': ('packages/android/inth-android/src/androidTest/',),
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


def fingerprint(suite: str, ref: str = 'HEAD') -> str:
    """Hash the suite's inputs at HEAD or replay a historical tree."""
    wanted = sorted(SUITES[suite] + COMMON)
    omit = EXCLUDED_PREFIXES.get(suite, ())
    listing = subprocess.run(['git', 'ls-tree', '-rz', '--end-of-options', ref, '--', *wanted],
                             capture_output=True, check=True).stdout
    digest = hashlib.sha256()
    digest.update('\0'.join([suite, *wanted, *EXCLUDE, *omit]).encode())
    for entry in listing.split(b'\0'):
        if not entry:
            continue
        path = entry.split(b'\t', 1)[1].decode(errors='surrogateescape')
        if not path.startswith(omit) and not excluded(path):
            digest.update(b'\0' + entry)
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
    for suite in SUITES:
        print(f'{suite}={fingerprint(suite)}')


if __name__ == '__main__':
    main()
