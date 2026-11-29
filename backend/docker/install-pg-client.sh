#!/bin/sh
# Installs what the backend needs from the operating system:
#   - OpenSSL, which Prisma's query engine links against.
#   - pg_dump 17, which "Back up now" runs.
#
# pg_dump must be at least as new as the server it dumps. Debian 12, which the
# Node images are built on, packages version 15, and that refuses to dump the
# PostgreSQL 17 server in docker-compose.yml. So the client comes from
# PostgreSQL's own package repository.
set -eu

apt-get update
apt-get install -y --no-install-recommends openssl ca-certificates curl

install -d /usr/share/postgresql-common/pgdg
curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
  https://www.postgresql.org/media/keys/ACCC4CF8.asc
. /etc/os-release
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" \
  > /etc/apt/sources.list.d/pgdg.list

apt-get update
apt-get install -y --no-install-recommends postgresql-client-17

apt-get purge -y curl
apt-get autoremove -y
rm -rf /var/lib/apt/lists/*
