#!/bin/sh

set -e

if [ -f /tmp/lando-entrypoint-ran ]; then
  rm /tmp/lando-entrypoint-ran
fi

LANDO_ALREADY_STARTED=0
if [ -f /tmp/lando-started ]; then
  LANDO_ALREADY_STARTED=1
fi

# Get the lando logger
. /helpers/log.sh

# Show the welcome message if this is a first boot
if [ ! -f "/tmp/lando-started" ]; then
  echo ""
  echo ""
  echo ""
  lando_blue     "                         STARTING UP                            "
  echo ""
  lando_pink      "         ██       █████  ███    ██ ██████   ██████             "
  lando_pink      "         ██      ██   ██ ████   ██ ██   ██ ██    ██            "
  lando_pink      "         ██      ███████ ██ ██  ██ ██   ██ ██    ██            "
  lando_pink      "         ██      ██   ██ ██  ██ ██ ██   ██ ██    ██            "
  lando_pink      "         ███████ ██   ██ ██   ████ ██████   ██████             "
  echo ""
  lando_blue      "       The best local development tool in the galaxy!          "
  echo ""
  echo ""
  lando_green     "==============================================================="
  echo ""
  echo ""
  touch /tmp/lando-started
fi

# Run user perm setup unless explicitly disabled
if [ -f "/helpers/user-perms.sh" ] && [ -z ${LANDO_NO_USER_PERMS+x} ] && [ ${LANDO_ALREADY_STARTED} = 0 ]; then
  # images without usermod/useradd cannot map the host user, the service has to start anyway
  /helpers/user-perms.sh || lando_warn "Could not set up the host user permissions, continuing without them"
fi;

# Run user load keys if we can, this requires bash right now so not
# all services will get keys, however generally if the service needs the keys
# its going to have bash
#
# TODO: would be awesome to make this POSIX compliant at some point
if [ -f "/helpers/load-keys.sh" ] && [ -x "$(command -v bash)" ]; then
  /helpers/load-keys.sh
fi;

# Run any sh scripts that we've loaded into the mix for autorun unless we've
# explictly disabled
#
# NOTE: these all need to be /bin/sh COMPLIANT, if they arent see the /bash-scripts
#
if [ -d "/scripts" ] && [ -z ${LANDO_NO_SCRIPTS+x} ]; then
  # not run-parts: debian's skips *.sh while busybox's runs them, and some images have none
  for script in /scripts/*; do
    case "${script##*/}" in
      *.sh) ;;
      *.*) continue ;;
    esac
    # scripts from a windows checkout or a 644 mount lack the x bit, sh runs them anyway
    if [ -x "$script" ]; then "$script" || echo "$script failed" >&2
    elif [ -f "$script" ]; then sh "$script" || echo "$script failed" >&2
    fi
  done
fi;

# Run any bash scripts that we've loaded into the mix for autorun unless we've
# explictly disabled
if [ -d "/bash-scripts" ] && [ -z ${LANDO_NO_SCRIPTS+x} ]; then
  if [ -x "$(command -v run-parts)" ] && [ -x "$(command -v bash)" ]; then
    run-parts /bash-scripts
  fi
fi

# Run the COMMAND
# @TODO: We should def figure out whether we can get away with running everything through exec at some point
lando_info "Lando handing off to: $@"

touch /tmp/lando-entrypoint-ran

# Try using EXEC
if [ -z ${LANDO_DROP_USER+x} ] && [ ! -z ${LANDO_NEEDS_EXEC+x} ]; then
  lando_debug "Running command with exec..."
  exec "$@" || tail -f /dev/null
fi;

# sh as PID 1 ignores the stop signal docker sends, TERM or the image STOPSIGNAL like QUIT for nginx and WINCH for httpd,
# so pass it on to the command, otherwise docker kills everything after its timeout
child=""
stop_child() {
  kill -"$1" "$child" 2>/dev/null || true
  wait "$child" || true
  exit 0
}
for signal in TERM INT QUIT WINCH; do trap "stop_child $signal" "$signal"; done

# Try to DROP DOWN to another user if we can
if [ ! -z ${LANDO_DROP_USER+x} ]; then
  lando_debug "Running command as ${LANDO_DROP_USER}..."
  su ${LANDO_DROP_USER} -c "$@" &
# Otherwise just run
else
  "$@" &
fi;
child=$!
wait "$child" || true

# keep the service alive when the command exits on its own, in the background so the trap still fires
trap 'exit 0' TERM INT QUIT WINCH
tail -f /dev/null &
child=$!
wait "$child"
