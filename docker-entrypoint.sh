#!/bin/sh
set -eu

mkdir -p /data

if [ "$(id -u)" = "0" ]; then
  chown -R sillage:sillage /data
  chmod 700 /data
  exec gosu sillage "$@"
fi

exec "$@"
