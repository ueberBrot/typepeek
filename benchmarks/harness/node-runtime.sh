#!/bin/sh
set -eu

version=$(cat .node-version)
if [ "$version" != '24.24.0' ]; then
	echo 'Update the sandbox runtime checksums for the pinned Node version.' >&2
	exit 1
fi

case $(uname -m) in
aarch64 | arm64)
	architecture=arm64
	checksum=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8
	;;
x86_64)
	architecture=x64
	checksum=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937
	;;
*)
	echo 'The sandbox requires Linux arm64 or x64.' >&2
	exit 1
	;;
esac

destination="$HOME/.local/typepeek-node"
if [ -x "$destination/bin/node" ] && [ "$("$destination/bin/node" --version)" = "v$version" ]; then
	exit 0
fi

temporary=$(mktemp -d)
trap 'rm -rf "$temporary"' EXIT HUP INT TERM
archive="node-v$version-linux-$architecture.tar.gz"
curl --fail --location --silent --show-error "https://nodejs.org/dist/v$version/$archive" --output "$temporary/$archive"
printf '%s  %s\n' "$checksum" "$archive" >"$temporary/checksum"
(cd "$temporary" && sha256sum --check checksum)
mkdir -p "$destination"
tar -xzf "$temporary/$archive" --strip-components=1 -C "$destination"
