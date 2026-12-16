#!/usr/bin/env bash
# Native instrumentation and Expo share the same fresh API 36 device settings.
set -euo pipefail

start_android() {
	local limit="${2:-300}" started left booted probe options
	local create=(create avd --name "${AVD_NAME}" --package "${IMAGE}" --device pixel_6)
	if [[ "$1" == expo ]]; then
		# Keep guest diagnostics even if adb goes offline mid-journey.
		options=(-logcat '*:v' -logcat-output "${OUT}/emulator-logcat.log")
	else
		create+=(--force)
		options=(-accel on)
	fi
	echo no | "${AVDMANAGER}" "${create[@]}" > "${OUT}/avd.log" 2>&1 || return 1
	started="${SECONDS}"
	# The pixel_6 defaults starve the software-rendered image until the
	# system_server watchdog kills it mid-suite.
	nohup "${ANDROID_HOME}/emulator/emulator" -avd "${AVD_NAME}" -port "${PORT}" \
		-no-window -no-audio -no-boot-anim -gpu swiftshader_indirect -cores 4 -memory 4096 \
		-no-snapshot "${options[@]}" > "${OUT}/emulator.log" 2>&1 &
	EMULATOR_PID=$!
	echo "${EMULATOR_PID}" > "${OUT}/emulator.pid"
	# A stuck adb call must not consume the whole job. macOS Expo runs
	# without GNU timeout, so only wrap probes on Linux CI.
	while (( (left = limit - (SECONDS - started)) > 0 )); do
		kill -0 "${EMULATOR_PID}" 2>/dev/null || return 1
		probe=("${ADB}" -s "${DEVICE}" shell getprop sys.boot_completed)
		if [[ "${GITHUB_ACTIONS:-}" == true && "${OSTYPE}" == linux* ]]; then
			(( left <= 5 )) || left=5
			probe=(timeout -s KILL "${left}" "${probe[@]}")
		fi
		if booted="$("${probe[@]}" 2>/dev/null)" && [[ "${booted%$'\r'}" == 1 ]]; then
			echo "Android boot took $(( SECONDS - started ))s." >&2
			return 0
		fi
		(( SECONDS - started < limit )) || return 1
		sleep 1
	done
	return 1
}

if [[ "${BASH_SOURCE[0]}" != "$0" ]]; then
	return
fi

: "${ANDROID_HOME:?ANDROID_HOME must point at the Android SDK}"
IMAGE="${INTH_ANDROID_IMAGE:-system-images;android-36;google_apis;x86_64}"
AVD_NAME="${INTH_AVD_NAME:-inth-ci}"
PORT="${INTH_EMULATOR_PORT:-5554}"
DEVICE="emulator-${PORT}"
ADB="${ANDROID_HOME}/platform-tools/adb"
AVDMANAGER="${ANDROID_HOME}/cmdline-tools/latest/bin/avdmanager"
OUT="${INTH_EMULATOR_LOG_DIR:-${RUNNER_TEMP:-/tmp}/android-emulator}"

case "${1:-}" in
start)
	mkdir -p "${OUT}"
	if ! start_android native; then
		echo "::error::The Android emulator exited or did not finish booting." >&2
		tail -n 40 "${OUT}/avd.log" "${OUT}/emulator.log" >&2 || true
		exit 1
	fi
	# Keep the screen on and unlocked so Compose and UIAutomator see a resumed activity.
	"${ADB}" -s "${DEVICE}" shell settings put system screen_off_timeout 2147483647
	"${ADB}" -s "${DEVICE}" shell svc power stayon true
	"${ADB}" -s "${DEVICE}" shell input keyevent 224
	"${ADB}" -s "${DEVICE}" shell input keyevent 82
	# Animations make Compose idling flaky on a software-rendered emulator.
	for setting in window_animation_scale transition_animation_scale animator_duration_scale; do
		"${ADB}" -s "${DEVICE}" shell settings put global "${setting}" 0
	done
	# Play services is busy for minutes after a first boot, and its ANR dialog
	# would cover the screen the tests read.
	"${ADB}" -s "${DEVICE}" shell settings put global hide_error_dialogs 1
	if [[ -n "${GITHUB_ENV:-}" ]]; then
		echo "ANDROID_SERIAL=${DEVICE}" >> "${GITHUB_ENV}"
	fi
	;;
stop)
	"${ADB}" -s "${DEVICE}" emu kill > /dev/null 2>&1 || true
	if [[ -f "${OUT}/emulator.pid" ]]; then
		kill "$(cat "${OUT}/emulator.pid")" > /dev/null 2>&1 || true
	fi
	;;
*)
	echo "usage: $0 start|stop" >&2
	exit 2
	;;
esac
