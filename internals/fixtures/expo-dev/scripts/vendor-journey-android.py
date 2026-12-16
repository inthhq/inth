#!/usr/bin/env python3
"""The real-vendor consent journey for the Expo E2E build, on Android.

The steps and traffic rules match the vendor steps in the bare fixture's
UIAutomator journey (react-native-bare/android/e2e/.../consent-journey.kt) and
the iOS half of this journey (vendor-journey.swift): a fresh install and a
refusal send no user data, a measurement grant delivers the probe, a withdrawal
stops every vendor once in-flight uploads settle, and a relaunch keeps the
refusal. It drives the installed app over adb with UIAutomator dumps, so it
does not depend on the Gradle setup of each Expo SDK. vendor-e2e.sh runs it and
checks Firebase from its log afterwards.

Usage: vendor-journey-android.py --serial emulator-5560 --backend http://127.0.0.1:39875 --out <dir>
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

args = argparse.Namespace(serial='', backend='', out=Path('.'), package='com.inth.expodev')
out = Path('.')
screens = out / 'screens'
adb = str(Path(os.environ.get('ANDROID_HOME', str(Path.home() / 'Library/Android/sdk'))) / 'platform-tools/adb')
# Vendors whose traffic the capture server records. Firebase is checked from its log.
TRAFFIC_VENDORS = ['posthog', 'mixpanel', 'amplitude', 'sentry']
# Longer than Sentry's 5-second replay upload interval.
VENDOR_QUIET_SECONDS = 6


class JourneyFailure(AssertionError):
    pass


def check(condition: bool, message: str) -> None:
    if not condition:
        raise JourneyFailure(message)


def device(*command: str) -> str:
    return subprocess.run([adb, '-s', args.serial, *command], check=True, text=True, capture_output=True).stdout


def fetch_json(path: str, body: dict | None = None) -> dict:
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(args.backend + path, data=data, headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=5) as response:
        return json.load(response)


# MARK: UI

def hierarchy() -> ET.Element:
    # UiAutomation times out connecting while system_server is busy after a first boot.
    deadline = time.monotonic() + 60
    while True:
        dumped = device('exec-out', 'uiautomator', 'dump', '/dev/tty')
        start, end = dumped.find('<?xml'), dumped.rfind('</hierarchy>')
        if start != -1 and end != -1:
            root = ET.fromstring(dumped[start:end + len('</hierarchy>')])
            # A system app's "isn't responding" dialog can outlive hide_error_dialogs when the
            # ANR came first (Pixel Launcher's, from the boot's unlock keys), and a dump then
            # holds only the dialog. Wait is what a user would press; it leaves the app alone.
            wait = find(root, 'android:id/aerr_wait')
            if wait is None or time.monotonic() > deadline:
                return root
            note(f"Dismissed a system ANR dialog: {next((n.get('text') for n in root.iter('node') if n.get('resource-id') == 'android:id/alertTitle'), '?')}")
            tap_node(wait)
            time.sleep(0.5)
            continue
        if time.monotonic() > deadline:
            break
        time.sleep(0.5)
    raise JourneyFailure(f'UIAutomator returned no hierarchy: {dumped[-400:]}')


def find(root: ET.Element, resource_id: str) -> ET.Element | None:
    return next((node for node in root.iter('node') if node.get('resource-id') == resource_id), None)


def await_node(resource_id: str, timeout: float = 30, matches=lambda node: True) -> ET.Element:
    deadline = time.monotonic() + timeout
    while True:
        root = hierarchy()
        node = find(root, resource_id)
        if node is not None and matches(node):
            return node
        if time.monotonic() > deadline:
            (out / 'failure-hierarchy.xml').write_text(ET.tostring(root, encoding='unicode'))
            raise JourneyFailure(f'Timed out waiting for {resource_id}; last {None if node is None else node.attrib}')
        time.sleep(0.3)


def bounds(node: ET.Element) -> tuple[int, int, int, int]:
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', node.get('bounds', '')))
    return x1, y1, x2, y2


def tap_node(node: ET.Element) -> None:
    x1, y1, x2, y2 = bounds(node)
    device('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))


def tap(resource_id: str) -> None:
    tap_node(await_node(resource_id))


def reveal(resource_id: str, timeout: float = 30) -> ET.Element:
    """Scroll the native preferences until the control sits above the pinned buttons.

    A hierarchy with neither the control nor a scroll container is not an answer yet:
    during an activity transition or reload, the old window can disappear before the
    preferences list has composed. Wait up to `timeout` seconds for one of the two to
    appear before scrolling or failing."""
    deadline = time.monotonic() + timeout
    scrolls = 0
    while True:
        root = hierarchy()
        node = find(root, resource_id)
        # Only a bottom footer can cover the list. Save may be in the top bar.
        pinned = [find(root, 'inth.footer'), find(root, 'inth.prefs.reject-all')]
        floor = min((bounds(item)[1] for item in pinned if item is not None), default=10**6)
        if node is not None and bounds(node)[3] < floor - 8:
            return node
        scrollable = next((item for item in root.iter('node') if item.get('scrollable') == 'true'), None)
        if scrollable is None:
            if time.monotonic() >= deadline:
                (out / 'failure-hierarchy.xml').write_text(ET.tostring(root, encoding='unicode'))
                raise JourneyFailure(f'No native scroll container for {resource_id}')
            time.sleep(0.3)
            continue
        if scrolls >= 12:
            (out / 'failure-hierarchy.xml').write_text(ET.tostring(root, encoding='unicode'))
            raise JourneyFailure(f'Not reachable: {resource_id}')
        x1, y1, x2, y2 = bounds(scrollable)
        middle = (x1 + x2) // 2
        device('shell', 'input', 'swipe', str(middle), str(y2 - (y2 - y1) // 5), str(middle), str(y1 + (y2 - y1) // 5), '400')
        scrolls += 1
        time.sleep(0.5)


def press(resource_id: str, label: str, value: str) -> None:
    """Tap a first-layer action and wait for the fixture label it sets.

    While SystemUI restarts after a first-boot ANR, InputDispatcher drops a touch with
    "no touchable window" though the prompt stays on screen. Tap once more only if the
    action is still shown and the label never changed, so the prompt cannot answer twice."""
    tap(resource_id)
    deadline = time.monotonic() + 15
    while True:
        root = hierarchy()
        node = find(root, label)
        if node is not None and node.get('text') == value:
            return
        action = find(root, resource_id)
        if action is None:
            break
        if time.monotonic() >= deadline:
            note(f'{resource_id}: the prompt stayed after the tap; tapped again')
            tap_node(action)
            break
        time.sleep(0.3)
    await_label(label, value)


def open_preferences() -> None:
    """Tap Privacy settings and wait for the native preferences sheet to compose.

    While SystemUI is busy, InputDispatcher can drop the tap and leave the fixture on
    screen; tap once more only if the opener is still shown and preferences never opened."""
    tap('fixture.open-preferences')
    deadline = time.monotonic() + 15
    while True:
        root = hierarchy()
        if find(root, PREFERENCES_SAVE) is not None:
            return
        opener = find(root, 'fixture.open-preferences')
        if opener is None:
            break
        if time.monotonic() >= deadline:
            note('fixture.open-preferences: preferences did not open after the tap; tapped again')
            tap_node(opener)
            break
        time.sleep(0.3)
    await_node(PREFERENCES_SAVE)


def await_label(resource_id: str, value: str) -> None:
    await_node(resource_id, matches=lambda node: node.get('text') == value)


def note(text: str) -> None:
    """A journey event worth reading in the summary that did not fail the run."""
    print(text)
    with (out / 'journey-notes.txt').open('a') as notes:
        notes.write(text + '\n')


def commit_preferences(button: str, label: str, value: str, redo=lambda: None) -> None:
    """Tap a preferences action and wait for the fixture label it sets.

    The sheet saves against the revision it opened on. A background change to the
    record while it is open (a queued delivery retrying against the offline backend
    does it) makes the save return concurrent-change, and the sheet shows its stale
    callout instead of closing. Reload and redo the edit once, as a user would, and
    note it; a second refusal fails the journey."""
    for attempt in (1, 2):
        tap(button)
        deadline = time.monotonic() + 60
        while True:
            root = hierarchy()
            node = find(root, label)
            if node is not None and node.get('text') == value:
                return
            if find(root, 'inth.prefs.stale') is not None:
                break
            if time.monotonic() > deadline:
                (out / 'failure-hierarchy.xml').write_text(ET.tostring(root, encoding='unicode'))
                raise JourneyFailure(f'Timed out waiting for {label}; last {None if node is None else node.attrib}')
            time.sleep(0.3)
        check(attempt == 1, f'The preferences sheet refused {button} as stale twice')
        capture(f'stale-{button.rsplit(".", 1)[-1]}')
        note(f'{button}: the sheet reported its settings changed while open; reloaded and saved again')
        tap('inth.prefs.stale.reload')
        deadline = time.monotonic() + 30
        while find(hierarchy(), 'inth.prefs.stale') is not None:
            check(time.monotonic() < deadline, 'The stale callout stayed after Load current settings')
            time.sleep(0.3)
        redo()


def capture(name: str) -> None:
    time.sleep(0.5)
    (screens / f'{name}.xml').write_text(ET.tostring(hierarchy(), encoding='unicode'))
    with (screens / f'{name}.png').open('wb') as file:
        subprocess.run([adb, '-s', args.serial, 'exec-out', 'screencap', '-p'], stdout=file, check=True)


def launch() -> None:
    device('shell', 'am', 'force-stop', args.package)
    device('shell', 'am', 'start', '-W', '-n', f'{args.package}/.MainActivity')


# MARK: Real vendor SDKs

def vendor_probes() -> list[dict]:
    return fetch_json('/e2e/state').get('vendorProbes', [])


def governed_capture(since: int) -> tuple[int, list[dict]]:
    """Capture requests after since. Sentry counts only replay items, the part Inth controls."""
    captured = fetch_json(f'/captured?kind=capture&since={since}')
    rows = [row for row in captured['requests']
            if row['vendor'] != 'sentry' or any(item.startswith('replay_') for item in row.get('items', []))]
    return captured['last'], rows


def counts(rows: list[dict]) -> dict[str, int]:
    return {vendor: sum(1 for row in rows if row['vendor'] == vendor) for vendor in TRAFFIC_VENDORS}


def await_vendor_probe(after: int, reason: str, analytics: bool) -> dict:
    """Wait for the probe the app reports after `after` earlier ones. Each SDK must accept the calls."""
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        probe = next((row for row in vendor_probes()[after:] if row.get('reason') == reason), None)
        if probe is not None:
            check(probe.get('started') is True, f'Vendor SDKs did not start: {probe}')
            check(not probe.get('errors'), f'Vendor SDK errors: {probe}')
            check(probe.get('measurementAllowed') is analytics, f'Probe ran with the wrong decision: {probe}')
            return probe
        time.sleep(0.25)
    raise JourneyFailure(f'No {reason} vendor probe after {after}')


def send_vendor_probe(analytics: bool, button: ET.Element | None = None) -> dict:
    """Tap the probe button, and once more if the app reported no probe for 10 seconds:
    a touch the emulator drops while SystemUI restarts never reaches the app."""
    count = len(vendor_probes())
    tap_node(button if button is not None else await_node('fixture.vendor-probe'))
    deadline = time.monotonic() + 10
    while not any(row.get('reason') == 'button' for row in vendor_probes()[count:]):
        if time.monotonic() > deadline:
            note('fixture.vendor-probe: no probe came of the tap; tapped again')
            tap('fixture.vendor-probe')
            break
        time.sleep(0.25)
    return await_vendor_probe(count, 'button', analytics)


def record_vendor_step(step: str, probe: dict, granted: bool, since: int, rows: list[dict], extra: dict | None = None) -> None:
    body = {'step': step, 'probe': probe.get('name'), 'granted': granted, 'since': since,
            'counts': counts(rows), 'requests': rows, **(extra or {})}
    fetch_json('/e2e/vendor-step', body)
    (out / f'{step}.json').write_text(json.dumps(body, indent=2, sort_keys=True))


def assert_vendors_silent(step: str, since: int, probe: dict, extra: dict | None = None) -> None:
    """No vendor may send user data after since. An absence needs a window: Mixpanel's
    native flush returns before its upload, and Sentry uploads replay every 5 seconds."""
    until = time.monotonic() + 8
    last, rows = governed_capture(since)
    while not rows and time.monotonic() < until:
        time.sleep(0.5)
        last, rows = governed_capture(since)
    record_vendor_step(step, probe, False, since, rows, extra)
    check(not rows, f'{step}: vendors sent user data without consent: {rows}')


def assert_vendors_capture(step: str, since: int, probe: dict) -> None:
    """Every SDK sends the probe event, and Sentry uploads replay, once measurement is granted."""
    name = probe['name']

    def sent(rows: list[dict], vendor: str) -> bool:
        return any(row['vendor'] == vendor and (vendor == 'sentry' or name in row.get('events', [])) for row in rows)

    deadline = time.monotonic() + 60
    _, rows = governed_capture(since)
    while not all(sent(rows, vendor) for vendor in TRAFFIC_VENDORS) and time.monotonic() < deadline:
        time.sleep(0.5)
        _, rows = governed_capture(since)
    record_vendor_step(step, probe, True, since, rows)
    for vendor in TRAFFIC_VENDORS:
        check(sent(rows, vendor), f"{step}: {vendor} sent no {'replay' if vendor == 'sentry' else name} after granting analytics: {rows}")


def await_firebase_event(name: str, timeout: float = 90) -> None:
    """Give Firebase time to log a granted probe before the journey withdraws.

    The app hands events to Google Play services' measurement service, which logs
    them once it has bound; on a cold emulator that bind can take tens of seconds.
    A withdrawal before then would leave the event queued under a refusal. This only
    waits: verify-vendor-firebase.py still fails the run if the event never shows."""
    log = out / 'firebase.log'
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        text = log.read_text(errors='replace') if log.exists() else ''
        if any(name in line and re.search(r'Logging event|Event logged', line) for line in text.splitlines()):
            return
        time.sleep(1)
    print(f'Firebase logged no {name} within {timeout:.0f} s; verify-vendor-firebase.py will report it')


def firebase_mark() -> int:
    log = out / 'device.log'
    return log.stat().st_size if log.exists() else 0


FIREBASE_INTERRUPTED = re.compile(
    rb'\bActivityManager: (?:ANR in |(?:Killing|Start proc) \d+:|Process (?=.*has died))'
    rb'com\.google\.android\.gms(?:\.persistent)?(?=[/\s]|$)'
    rb'|\bFA\s*: (?:Service connection (?:suspended|failed)|Disconnected from device MeasurementService)'
)


def firebase_connects(mark: int, timeout: float) -> bool:
    """Wait for Play services to accept the app's grant on a working connection.

    Read Firebase and ActivityManager in order. An ANR in the persistent process
    can kill the measurement service seconds later, even after it accepted the
    grant. Firebase's normal idle disconnect leaves the service healthy."""
    log = out / 'device.log'
    storage = re.compile(
        rb'\bFA-SVC\s*: Setting storage consent for package: ' + re.escape(args.package.encode())
        + rb', .*?\banalytics_storage=(granted|denied)\b'
    )
    bound = granted = False
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if log.exists():
            with log.open('rb') as file:
                file.seek(mark)
                interrupted = False
                for line in file:
                    if not line.endswith(b'\n'):
                        break  # logcat is still writing this line.
                    mark += len(line)
                    if FIREBASE_INTERRUPTED.search(line):
                        interrupted = interrupted or bound
                        bound = granted = False
                    elif re.search(rb'\bFA\s*: Connected to remote service\b', line):
                        bound = True
                    elif bound and (consent := storage.search(line)):
                        granted = consent[1] == b'granted'
                if bound and granted:
                    return True
                if interrupted and not bound:
                    return False
        time.sleep(1)
    return False


def send_granted_probe(mark: int) -> tuple[int, dict]:
    # A hierarchy dump can take seconds. Check for service failures through that
    # dump, and relaunch at most once before sending the named probe.
    button = await_node('fixture.vendor-probe')
    if not firebase_connects(mark, 60):
        note('Firebase lost its connection or did not confirm the grant; relaunched the app')
        mark = firebase_mark()
        launch()
        await_label('fixture.analytics', 'analytics:granted')
        button = await_node('fixture.vendor-probe')
        check(firebase_connects(mark, 90), 'Firebase did not confirm the grant after a relaunch')
    since = governed_capture(0)[0]
    return since, send_vendor_probe(True, button)


def vendor_traffic_settles(after: int) -> tuple[int, list[dict]]:
    """Withdrawal may finish uploads already in flight; Sentry documents a final replay
    segment after stop and uploads replay every 5 seconds. Wait until vendor traffic
    has been quiet for longer than that interval."""
    deadline = time.monotonic() + 30
    last, rows = governed_capture(after)
    quiet_since, seen = time.monotonic(), len(rows)
    while time.monotonic() - quiet_since < VENDOR_QUIET_SECONDS and time.monotonic() < deadline:
        time.sleep(0.5)
        last, rows = governed_capture(after)
        if len(rows) != seen:
            quiet_since, seen = time.monotonic(), len(rows)
    check(time.monotonic() - quiet_since >= VENDOR_QUIET_SECONDS, f'Vendor traffic did not stop after withdrawal: {rows}')
    return last, rows


# MARK: Journey

# Save keeps its tag whether the theme places it in the top bar or the footer.
PREFERENCES_SAVE = 'inth.prefs.save'
# The settings screen names each purpose switch after the policy's control.
MEASUREMENT_SWITCH = 'inth.prefs.control.purpose:analytics.switch'

def journey() -> None:
    # The runner installs into a new AVD, so the app has no stored subject.
    launch()
    # Vendor step 1: a fresh install sends nothing, including the launch probe.
    assert_vendors_silent('vendor-1-fresh-install', 0, await_vendor_probe(0, 'startup', False))
    await_node('inth.first-layer.reject-all', timeout=60)
    capture('01-fresh-prompt')

    press('inth.first-layer.reject-all', 'fixture.prompt', 'prompt:none')
    capture('02-rejected')
    # Vendor step 2: a refusal keeps every vendor silent.
    reject_seq = governed_capture(0)[0]
    assert_vendors_silent('vendor-2-reject-all', reject_seq, send_vendor_probe(False))

    open_preferences()

    def switch_measurement(on: bool) -> None:
        switch = reveal(MEASUREMENT_SWITCH)
        check(switch.get('checked') == str(not on).lower(), f'Measurement already {"on" if on else "off"}: {switch.attrib}')
        tap(MEASUREMENT_SWITCH)
        await_node(MEASUREMENT_SWITCH, matches=lambda node: node.get('checked') == str(on).lower())

    def switch_measurement_on() -> None:
        switch_measurement(True)

    def switch_measurement_off() -> None:
        switch_measurement(False)

    switch_measurement_on()
    capture('03-measurement-switched-on')
    granting = firebase_mark()
    commit_preferences(PREFERENCES_SAVE, 'fixture.analytics', 'analytics:granted', switch_measurement_on)
    capture('04-measurement-granted')
    # Vendor step 3: measurement is the category every helper defaults to.
    grant_seq, grant_probe = send_granted_probe(granting)
    assert_vendors_capture('vendor-3-grant-measurement', grant_seq, grant_probe)
    await_firebase_event(grant_probe['name'])

    open_preferences()
    # The settings list is lazy: scroll the switch into view before reading it.
    reveal(MEASUREMENT_SWITCH)
    await_node(MEASUREMENT_SWITCH, matches=lambda node: node.get('checked') == 'true')
    capture('05-preferences-before-withdrawal')
    # The fixture policy's settings surface offers Save and no Reject all, so withdraw
    # the way a visitor would there: switch measurement off and save.
    switch_measurement_off()
    commit_preferences(PREFERENCES_SAVE, 'fixture.analytics', 'analytics:denied', switch_measurement_off)
    capture('06-withdrawn')
    # Vendor step 4: after in-flight uploads settle, a withdrawal stops every vendor.
    withdraw_seq, in_flight = vendor_traffic_settles(governed_capture(0)[0])
    assert_vendors_silent('vendor-4-withdraw', withdraw_seq, send_vendor_probe(False), {'inFlightAfterWithdrawal': in_flight})

    probes_before_relaunch = len(vendor_probes())
    launch()
    # Vendor step 5: the saved refusal holds across a relaunch.
    assert_vendors_silent('vendor-5-relaunch-refused', withdraw_seq, await_vendor_probe(probes_before_relaunch, 'startup', False))
    await_label('fixture.prompt', 'prompt:none')
    await_label('fixture.analytics', 'analytics:denied')
    capture('07-relaunched-refused')


def main() -> None:
    global args, out, screens, adb
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--serial', required=True)
    parser.add_argument('--backend', required=True, help='E2E backend origin as the host reaches it')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--package', default='com.inth.expodev')
    args = parser.parse_args()
    out = args.out.resolve()
    screens = out / 'screens'
    screens.mkdir(parents=True, exist_ok=True)
    adb = str(Path(os.environ.get('ANDROID_HOME', str(Path.home() / 'Library/Android/sdk'))) / 'platform-tools/adb')
    try:
        journey()
    finally:
        try:
            capture('final-or-failure')
        except Exception as error:  # noqa: BLE001 - evidence must not hide the journey's failure
            print(f'Could not capture the final frame: {error}')
    print('Android vendor journey passed')


if __name__ == '__main__':
    main()
