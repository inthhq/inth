#!/usr/bin/env python3
"""Decide which native suites still need to run. A missing proof means run."""

from __future__ import annotations

import functools
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

SUITES = {
    'kernel': 'Android kernel instrumented suite',
    'demo': 'Consent demo journeys',
}
JOB = 'Native instrumented suites (kernel and consent demo)'
WORKFLOW = '.github/workflows/android-emulator.yml'


def passed(item: dict) -> bool:
    return item.get('status') == 'completed' and item.get('conclusion') == 'success'


@functools.lru_cache(maxsize=None)
def actions(path: str) -> dict:
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError
    result = subprocess.run(
        ['gh', 'api', f'repos/{os.environ["GITHUB_REPOSITORY"]}/actions/{path}'],
        timeout=min(remaining, 5), capture_output=True, check=True,
    )
    return json.loads(result.stdout)


def verified_step(run: str, attempt: str, step_name: str) -> bool:
    # Check the exact attempt, so a rerun cannot turn a skipped step into a pass.
    path = f'runs/{run}/attempts/{attempt}'
    source = actions(path)
    repo = int(os.environ['GITHUB_REPOSITORY_ID'])
    if not (source['id'] == int(run) and source['run_attempt'] == int(attempt)
            and source['event'] == 'pull_request' and source['path'] == WORKFLOW
            and source['repository']['id'] == source['head_repository']['id'] == repo
            and passed(source)):
        return False
    jobs = [job for job in actions(f'{path}/jobs')['jobs'] if job['name'] == JOB]
    if len(jobs) != 1 or not passed(jobs[0]):
        return False
    steps = [step for step in jobs[0]['steps'] if step['name'] == step_name]
    return len(steps) == 1 and passed(steps[0])


def prior_pass(suite: str, digest: str) -> str | None:
    env = os.environ
    name = suite.upper()
    if env['GITHUB_EVENT_NAME'] not in ('pull_request', 'push'):
        return None
    # The second check runs after the APK build, only for suites it selected.
    if env.get(f'RUN_{name}') == 'false':
        return 'already verified in the plan'
    prefix = f'android-emulator-passed-{suite}-{digest}-'
    key = re.compile(prefix + r'([1-9][0-9]*)-([1-9][0-9]*)')
    if key.fullmatch(env.get(f'PASSED_{name}', '')):
        return 'passed on this ref or its base'
    if env['GITHUB_EVENT_NAME'] != 'pull_request' or not env.get('GH_TOKEN'):
        return None
    try:
        event = json.loads(Path(env['GITHUB_EVENT_PATH']).read_text())
        if (event['repository']['private'] is not True
                or str(event['pull_request']['head']['repo']['id']) != env['GITHUB_REPOSITORY_ID']):
            return None
        # Other PRs' caches are an index only. Never download their contents.
        entries = actions(f'caches?key={prefix}&sort=created_at&per_page=5')['actions_caches']
        for entry in entries:
            match = key.fullmatch(entry['key'])
            if not match or not re.fullmatch(r'refs/pull/[1-9][0-9]*/merge', entry['ref']):
                continue
            run, attempt = match.groups()
            if run != env['GITHUB_RUN_ID'] and verified_step(run, attempt, f'{SUITES[suite]} ({digest})'):
                return f'passed in run {run}, attempt {attempt}'
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError, AttributeError) as error:
        print(f'Could not verify an earlier {suite} pass ({type(error).__name__}). Running it.', file=sys.stderr)
    return None


if __name__ == '__main__':
    deadline = time.monotonic() + 12
    selected = []
    for suite in SUITES:
        digest = os.environ[suite.upper()]
        if not re.fullmatch('[0-9a-f]{64}', digest):
            raise SystemExit(f'Invalid {suite} fingerprint')
        proof = prior_pass(suite, digest)
        if not proof:
            selected.append(suite)
        print(f'run_{suite}={str(not proof).lower()}')
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as summary:
            print(f'- {SUITES[suite]} will run.' if not proof else f'- {SUITES[suite]} {proof}.', file=summary)
    print(f'run_native={str(bool(selected)).lower()}')
