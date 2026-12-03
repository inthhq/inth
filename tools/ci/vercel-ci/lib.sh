# Helpers for the Vercel CI tasks in turbo.json. Source this file from a task
# script; it sets strict mode.
#
# Each Vercel CI task runs in its own container, as root and without sudo.
# Only the repository directory carries over from bootstrapping, so system
# packages and tools a task needs are installed by the task itself. Every
# download is pinned by version and SHA-256.
set -euo pipefail

VCI_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
VCI_TOOLS="${VCI_TOOLS:-/opt/vercel-ci}"
mkdir -p "${VCI_TOOLS}"
cd "${VCI_ROOT}"

vci_log() {
	printf '\n==> %s\n' "$*"
}

# vci_fetch <url> <sha256> <file>
vci_fetch() {
	curl -fsSL --retry 3 --retry-delay 5 -o "$3" "$1"
	echo "$2  $3" | sha256sum -c --quiet
}

vci_is_ubuntu() {
	command -v apt-get > /dev/null
}

# vci_packages <amazon linux packages> -- <ubuntu packages>
vci_packages() {
	local dnf_packages=() apt_packages=() target=dnf
	for package in "$@"; do
		if [[ "${package}" == -- ]]; then
			target=apt
		elif [[ "${target}" == dnf ]]; then
			dnf_packages+=("${package}")
		else
			apt_packages+=("${package}")
		fi
	done
	if vci_is_ubuntu; then
		[[ ${#apt_packages[@]} -eq 0 ]] && return 0
		vci_log "apt-get install ${apt_packages[*]}"
		DEBIAN_FRONTEND=noninteractive apt-get update -qq
		DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "${apt_packages[@]}" > /dev/null
	else
		[[ ${#dnf_packages[@]} -eq 0 ]] && return 0
		vci_log "dnf install ${dnf_packages[*]}"
		dnf install -y -q "${dnf_packages[@]}" > /dev/null
	fi
}

# Zig 0.15.2, the version the native CLI job pins.
vci_install_zig() {
	local version=0.15.2
	local sha256=02aa270f183da276e5b5920b1dac44a63f1a49e55050ebde3aecc9eb82f93239
	local dir="${VCI_TOOLS}/zig-x86_64-linux-${version}"
	if [[ ! -x "${dir}/zig" ]]; then
		vci_log "Install Zig ${version}"
		vci_fetch "https://ziglang.org/download/${version}/zig-x86_64-linux-${version}.tar.xz" "${sha256}" "${VCI_TOOLS}/zig.tar.xz"
		tar -xJf "${VCI_TOOLS}/zig.tar.xz" -C "${VCI_TOOLS}"
		rm "${VCI_TOOLS}/zig.tar.xz"
	fi
	export PATH="${dir}:${PATH}"
}

# CMake 3.31.6, near what GitHub's ubuntu-24.04 image carries.
vci_install_cmake() {
	local version=3.31.6
	local sha256=5a1133ff103c71eb5120e2cc3de922733e7d8a26a98ae716397e8676adb367bf
	local dir="${VCI_TOOLS}/cmake-${version}-linux-x86_64"
	if [[ ! -x "${dir}/bin/cmake" ]]; then
		vci_log "Install CMake ${version}"
		vci_fetch "https://github.com/Kitware/CMake/releases/download/v${version}/cmake-${version}-linux-x86_64.tar.gz" "${sha256}" "${VCI_TOOLS}/cmake.tar.gz"
		tar -xzf "${VCI_TOOLS}/cmake.tar.gz" -C "${VCI_TOOLS}"
		rm "${VCI_TOOLS}/cmake.tar.gz"
	fi
	export PATH="${dir}/bin:${PATH}"
}

# tini as a subreaper. The task container's PID 1 does not reap orphans, so a
# test that kills a detached process and then probes its PID sees a zombie.
vci_install_tini() {
	local sha256=c5b0666b4cb676901f90dfcb37106783c5fe2077b04590973b885950611b30ee
	if [[ ! -x "${VCI_TOOLS}/tini" ]]; then
		vci_fetch https://github.com/krallin/tini/releases/download/v0.19.0/tini-static-amd64 "${sha256}" "${VCI_TOOLS}/tini"
		chmod +x "${VCI_TOOLS}/tini"
	fi
}

# vci_reaped <command...>: run a command under tini as subreaper.
vci_reaped() {
	vci_install_tini
	"${VCI_TOOLS}/tini" -s -g -- "$@"
}

# Headless Chromium and its system libraries for every Playwright version in
# the workspace, as setup-sdk installs them. Needs the Ubuntu image (apt-get).
vci_install_browsers() {
	vci_log "Install Playwright browsers"
	bun scripts/install-browsers.ts --with-deps --only-shell
}

# The full CI plan for the SDK, from the same planner GitHub Actions uses.
vci_plan() {
	CI_PRODUCTS="${1:-sdk}" CI_DIFF_BASE='' GITHUB_OUTPUT='' GITHUB_STEP_SUMMARY='' node tools/ci/plan.ts
}

# vci_filters <json array of directories>: one turbo --filter per directory.
vci_filters() {
	jq -r '.[] | "--filter=./" + .' <<< "$1"
}
