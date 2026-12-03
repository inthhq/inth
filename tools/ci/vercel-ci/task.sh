#!/usr/bin/env bash
# The Vercel CI tasks that are not plain package scripts: each one does what
# the GitHub Actions job of the same name in .github/workflows/ci.yml did
# before it moved to Vercel CI.
# The root package.json runs them as `ci:*` scripts, and turbo.json tags those
# root tasks for Vercel CI.
#
#   tools/ci/vercel-ci/task.sh cli-native
#   tools/ci/vercel-ci/task.sh sdk-scripts
#   tools/ci/vercel-ci/task.sh sdk-tests packages|workspaces
#   tools/ci/vercel-ci/task.sh browser <examples|starters|compat|parity|journeys|styles>
#   tools/ci/vercel-ci/task.sh browser <kind> <i/n>   # every n-th target, from the i-th
#   tools/ci/vercel-ci/task.sh browser parity rest
#   tools/ci/vercel-ci/task.sh browser parity stories <i/n>
#   tools/ci/vercel-ci/task.sh react-native
#   tools/ci/vercel-ci/task.sh react-native-compat <cell>
#   tools/ci/vercel-ci/task.sh android
# shellcheck source=tools/ci/vercel-ci/lib.sh
source "$(dirname "$0")/lib.sh"

# Native CLI on Linux x64: native and package tests with a real Secret
# Service keyring, then the packed CLI on Debian 12's older glibc. Runs on the
# Amazon Linux image, the one that can run Docker.
cli_native() {
	vci_packages clang make zlib-devel libsecret gnome-keyring dbus dbus-x11 procps-ng -- &
	local pid_pkgs=$!
	vci_install_zig &
	local pid_zig=$!
	vci_install_cmake &
	local pid_cmake=$!
	vci_install_tini &
	local pid_tini=$!

	local status=0 pid
	for pid in "${pid_pkgs}" "${pid_zig}" "${pid_cmake}" "${pid_tini}"; do
		wait "${pid}" || status=1
	done
	[[ "${status}" -eq 0 ]] || exit "${status}"

	export PATH="${VCI_TOOLS}/zig-x86_64-linux-0.15.2:${VCI_TOOLS}/cmake-3.31.6-linux-x86_64/bin:${PATH}"
	# Pin the Linux ABI instead of inheriting the image's newer glibc.
	export SCRIPTC_CC=zigcc SCRIPTC_TARGET=x86_64-linux-gnu.2.36
	# Each fixture build is single-threaded; one at a time took 10 of the
	# task's 13 minutes.
	SCRIPTC_BUILD_JOBS="$(nproc)"
	export SCRIPTC_BUILD_JOBS
	vci_log "Native and package tests"
	vci_reaped dbus-run-session -- sh -c 'printf "test-only\n" | gnome-keyring-daemon --unlock --components=secrets >/dev/null; pnpm --filter @inth/cli test && pnpm --filter @inth/cli test:package'
	vci_log "Linux package on the oldest supported glibc"
	sh packages/cli/scripts/test-linux-baseline.sh packages/cli/artifacts/inth-cli-linux-*.tgz packages/cli/build/native-linux-*
}

# SDK repository tooling tests. The Maven publishing tests sign with gpg and
# pack bundles with zip.
sdk_scripts() {
	vci_packages -- gnupg zip unzip
	pnpm sdk:test:scripts
}

# SDK package tests and SDK workspace tests. Most suites run in Chromium, so
# this needs the Ubuntu image.
sdk_tests() {
	local key
	case "${1:-}" in
	packages) key=sdkPackageTests ;;
	workspaces) key=sdkWorkspaceTests ;;
	*)
		echo "usage: $0 sdk-tests packages|workspaces" >&2
		exit 2
		;;
	esac
	export NODE_OPTIONS=--max-old-space-size=6144
	local filters
	mapfile -t filters < <(vci_filters "$(vci_plan sdk | jq -c ".${key}")")
	if [[ "${key}" == sdkPackageTests ]]; then
		# @inth/svelte's tests import a SvelteKit doc snippet whose tsconfig
		# extends $app/tsconfig, which only `svelte-kit sync` writes.
		pnpm --dir internals/doc-snippets/sveltekit exec svelte-kit sync
	fi
	# Check remote cache status before installing Chromium (~27s). Read the
	# dry-run JSON from a temp file so large plans never hit ARG_MAX.
	local dry_json misses
	dry_json="$(mktemp)"
	if pnpm turbo run test --dry=json "${filters[@]}" > "${dry_json}" 2>/dev/null; then
		misses="$(jq '[.tasks[] | select(.task == "test" and .cache.status != "HIT")] | length' "${dry_json}")"
	else
		misses=1
	fi
	rm -f "${dry_json}"
	if [[ "${misses}" -gt 0 ]]; then
		vci_install_browsers &
		local pid_browsers=$!
		vci_install_tini &
		local pid_tini=$!
		local status=0
		wait "${pid_browsers}" || status=1
		wait "${pid_tini}" || status=1
		[[ "${status}" -eq 0 ]] || exit "${status}"
	else
		vci_log "All ${key} test tasks are cached; skipping Playwright browser install"
		vci_install_tini
	fi
	# Two at a time, as on GitHub: the browser suites each start Chromium.
	vci_log "turbo run test ${filters[*]}"
	vci_reaped pnpm turbo run test --concurrency=2 --continue "${filters[@]}"
}

# One browser integration group, with every target the planner lists for a
# full run. A group that runs its targets one after another can take one
# slice, `i/n`, so it fits Vercel CI's 15-minute limit. The parity group runs
# in parts instead (see scripts/ci-browser.ts): `rest`, or `stories i/n`, one
# slice of the paired stories.
browser() {
	local kind="${1:?usage: $0 browser <kind>}" slice=''
	if [[ "${kind}" == parity && -n "${2:-}" ]]; then
		export CI_PARITY_PART="$2"
		if [[ "$2" == stories ]]; then
			export PARITY_STORY_SHARD="${3:?usage: $0 browser parity stories <i/n>}"
		fi
	elif [[ -n "${2:-}" ]]; then
		slice="$2"
		[[ "${slice}" =~ ^([0-9]+)/([0-9]+)$ ]] && ((BASH_REMATCH[1] >= 1 && BASH_REMATCH[1] <= BASH_REMATCH[2])) \
			|| { echo "usage: $0 browser <kind> <i/n>" >&2; exit 2; }
	fi
	local targets
	targets="$(vci_plan sdk | jq -r --arg kind "${kind}" '.browser[] | select(.kind == $kind) | .targets')"
	[[ -n "${targets}" ]] || { echo "The planner has no browser group named ${kind}." >&2; exit 2; }
	if [[ -n "${slice}" ]]; then
		targets="$(jq -rn --arg targets "${targets}" --argjson i "${slice%/*}" --argjson n "${slice#*/}" \
			'[$targets | split(",") | to_entries[] | select(.key % $n == $i - 1) | .value] | join(",")')"
	fi
	export NODE_OPTIONS=--max-old-space-size=6144
	vci_install_browsers &
	local pid_browsers=$!
	vci_install_tini &
	local pid_tini=$!
	local pid_build=''
	# `parity` and `styles` immediately run targeted Turbo builds for their
	# Storybooks / style benches, which already restore upstream SDK builds.
	if [[ "${kind}" != parity && "${kind}" != styles ]]; then
		vci_log "Build the SDK packages"
		pnpm turbo run build --concurrency=4 --filter='./packages/sdk/*' &
		pid_build=$!
	fi
	local status=0
	wait "${pid_browsers}" || status=1
	wait "${pid_tini}" || status=1
	if [[ -n "${pid_build}" ]]; then
		wait "${pid_build}" || status=1
	fi
	[[ "${status}" -eq 0 ]] || exit "${status}"
	vci_log "Browser integration (${kind}): ${targets}"
	local server_logs=''
	[[ "${kind}" == compat ]] && server_logs=1
	CI_INTEGRATION="${kind}" CI_TARGETS="${targets}" COMPAT_PRINT_SERVER_LOGS="${server_logs}" \
		vci_reaped bun scripts/ci-browser.ts
}

react_native() {
	vci_log "Build, check types and test"
	pnpm turbo run build check-types test --concurrency=2 --continue \
		--filter=./packages/react-native \
		--filter=./benchmarks/mobile \
		--filter=./internals/doc-snippets/expo \
		--filter=./internals/fixtures/expo-dev \
		--filter=./internals/fixtures/react-native-bare
	vci_log "Resolve the binding the way a host app autolinks it"
	bun scripts/react-native-autolink.ts
}

react_native_compat() {
	local cell="${1:?usage: $0 react-native-compat <cell>}"
	vci_log "Build the React Native package"
	pnpm turbo run build --filter=./packages/react-native
	vci_log "Packed types, SDK source types, Codegen and Expo prebuild (${cell})"
	bun scripts/mobile-compatibility.ts --cell "${cell}" --output "$(mktemp -d)/mobile-compatibility"
}

# JDK 17 and the Android SDK command-line tools. Gradle downloads the
# platforms and build-tools each project needs once the licenses are accepted.
install_android() {
	export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
	export ANDROID_HOME="${VCI_TOOLS}/android-sdk"
	export ANDROID_SDK_ROOT="${ANDROID_HOME}"
	local zip=commandlinetools-linux-17093898_latest.zip
	local need_tools=false
	[[ ! -d "${ANDROID_HOME}/cmdline-tools/latest/bin" ]] && need_tools=true

	vci_packages -- openjdk-17-jdk-headless unzip &
	local pid_pkgs=$!
	local pid_fetch=''
	if [[ "${need_tools}" == true ]]; then
		vci_log "Install the Android SDK command-line tools"
		vci_fetch "https://dl.google.com/android/repository/${zip}" \
			c71a5ad028f8cd0ed744b0876beb0007f93d082a7ba3e215685bb2b6420da9d3 "${VCI_TOOLS}/${zip}" &
		pid_fetch=$!
	fi
	local status=0
	wait "${pid_pkgs}" || status=1
	if [[ -n "${pid_fetch}" ]]; then
		wait "${pid_fetch}" || status=1
	fi
	[[ "${status}" -eq 0 ]] || exit "${status}"

	if [[ "${need_tools}" == true ]]; then
		unzip -q "${VCI_TOOLS}/${zip}" -d "${VCI_TOOLS}"
		mkdir -p "${ANDROID_HOME}/cmdline-tools"
		mv "${VCI_TOOLS}/cmdline-tools" "${ANDROID_HOME}/cmdline-tools/latest"
		rm "${VCI_TOOLS}/${zip}"
	fi
	# This sdkmanager no longer takes --licenses, and Gradle installs the
	# platform and build-tools only when the license files exist. These are the
	# hashes of the current Android SDK license texts.
	mkdir -p "${ANDROID_HOME}/licenses"
	printf '\n%s\n%s\n%s' 8933bad161af4178b1185d1a37fbf41ea5269c55 d56f5187479451eabf01fb78af6dfcb131a6481e 24333f8a63b6825ea9c5514f83c2829b004d1fee \
		> "${ANDROID_HOME}/licenses/android-sdk-license"
}

android() {
	install_android
	cd packages/android
	# Maven Central answers bursts with 429. Gradle retries those itself with a
	# doubling backoff; the loop covers what remains, and its last attempt
	# skips Google's mirror in case the mirror is what failed.
	vci_log "Fetch the Robolectric android-all jars"
	local attempt mirror fetched=false
	for attempt in 1 2 3; do
		mirror=true
		[[ "${attempt}" -eq 3 ]] && mirror=false
		if timeout 600 ./gradlew :inth-consent-ui:fetchRobolectricRuntime \
			-Pinth.mavenCentralMirror="${mirror}" \
			-Dorg.gradle.internal.repository.max.tentatives=6 \
			-Dorg.gradle.internal.repository.initial.backoff=2000 \
			--no-configuration-cache --console=plain; then
			fetched=true
			break
		fi
		echo "Robolectric fetch attempt ${attempt} failed; retrying." >&2
		./gradlew --stop || true
		[[ "${attempt}" -lt 3 ]] && sleep $((attempt * 60))
	done
	[[ "${fetched}" == true ]] || exit 1
	vci_log "Test the Kotlin core and stage the Android libraries"
	./gradlew \
		:inth-core:test \
		:inth-android:testDebugUnitTest \
		:inth-consent-ui:testDebugUnitTest \
		:inth-core:publishAllPublicationsToStagingRepository \
		:inth-android:publishAllPublicationsToStagingRepository \
		:inth-consent-ui:publishAllPublicationsToStagingRepository \
		--no-configuration-cache --console=plain
	cd "${VCI_ROOT}"
	vci_log "Resolve the staged libraries in an isolated consumer app"
	local native_version
	native_version="$(sed -n 's/^inth.native.version=//p' packages/android/gradle.properties)"
	python3 packages/android/consumer-smoke/verify.py \
		--staging-repository packages/android/build/maven-staging \
		--version "${native_version}" --output "$(mktemp -d)/inth-android-consumer"
	vci_log "Test and assemble the React Native Android binding"
	cd packages/react-native/android
	INTH_MAVEN_URL="file://${VCI_ROOT}/packages/android/build/maven-staging" \
		./gradlew :inth-react-native:testDebugUnitTest :inth-react-native:assembleRelease --console=plain
}

job="${1:-}"
shift || true
case "${job}" in
cli-native) cli_native ;;
sdk-scripts) sdk_scripts ;;
sdk-tests) sdk_tests "$@" ;;
browser) browser "$@" ;;
react-native) react_native ;;
react-native-compat) react_native_compat "$@" ;;
android) android ;;
*)
	sed -n '2,17p' "$0" >&2
	exit 2
	;;
esac
