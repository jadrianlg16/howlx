#!/bin/sh
# Starts the API as the unprivileged `howlx` user.
#
# It begins as root for one reason: images before this one ran the service as
# root, so a howlx_transcripts volume they populated holds root-owned files,
# which tempfile.mkstemp created mode 0600. Anything in the storage directory
# not owned by `howlx` is handed over, then the process drops to that user
# for good. On a volume that is already right, `find` changes nothing.
#
# Started as a non-root user (`docker run --user`), it skips straight to the
# command and leaves the volume as it is.
set -eu

STORAGE_DIR="${TRANSCRIPT_STORAGE_DIR:-/app/transcript_storage}"

if [ "$(id -u)" = "0" ]; then
    mkdir -p "$STORAGE_DIR"
    if ! find "$STORAGE_DIR" ! -user howlx -exec chown howlx:howlx {} +; then
        echo "warning: could not hand $STORAGE_DIR to the howlx user;" \
            "saved analyses may be unreadable" >&2
    fi
    exec setpriv --reuid=howlx --regid=howlx --init-groups -- "$@"
fi

exec "$@"
