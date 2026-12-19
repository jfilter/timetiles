# Production Deployment

Full documentation at **[docs.timetiles.io/self-hosting](https://docs.timetiles.io/self-hosting/)**.

## Bootstrap (Fresh Ubuntu 22.04+, 24.04 Recommended)

```bash
curl -fsSL https://raw.githubusercontent.com/jfilter/timetiles/main/deployment/bootstrap/install.sh | sudo bash
```

## Manual Setup

Bootstrap does all of this on a fresh host. A manual install also has to substitute
`${DOMAIN_NAME}` in `nginx/sites-enabled/*.conf` and provide a temporary certificate
before nginx can start; the full steps are in the
[Docker Compose quick start](https://docs.timetiles.io/self-hosting/deployment/#docker-compose-recommended).

```bash
./timetiles setup                             # create .env.production, then edit it
./timetiles pull                              # pull images
./timetiles up                                # start
./timetiles ssl                               # SSL via Let's Encrypt
./timetiles create-admin you@example.com      # first admin account
```

## CLI

```bash
timetiles status     # service health
timetiles logs       # view logs
timetiles backup     # create backup
timetiles update     # refresh deployment files + images, redeploy
timetiles check      # full verification
```

**Before the first update from an automatically named Docker bridge**, plan a [network migration](#docker-bridge-and-host-firewall). The update runs Compose directly and can interrupt the stack when the network settings change.

## Directory Structure

After installation, the bootstrap places a real git working tree at
`/opt/timetiles-src/` (sparse-checkout: `deployment/`, `apps/web/config/`, plus
`apps/timescrape/` and the scraper SDK sources under `packages/` when the
scraper is enabled) and points
`/opt/timetiles` at it via a symlink. `timetiles update` fetches the release tag
`v$TIMETILES_VERSION` (or `main` when the version is `latest` or `edge`) and runs
`git reset --hard`, so local edits to tracked files are discarded. Operator state is
`.gitignore`d inside `deployment/` and survives the update. The update then waits for the
web health check and exits non-zero if the new release never becomes healthy; roll back by
setting `TIMETILES_VERSION` to the previous release and running `timetiles update` again.

```
/opt/timetiles-src/                    # Real git working tree
├── .git/
└── deployment/
    ├── timetiles                      # CLI script (tracked)
    ├── docker-compose.prod.yml        # Service definitions (tracked)
    ├── nginx/, allinone/, …           # Other tracked deployment files
    ├── .env.production                # Operator state (.gitignored)
    ├── docker-compose.override.yml    # Operator override (.gitignored)
    ├── backups/, uploads/, logs/, …   # Runtime state (.gitignored)
    └── credentials.txt                # Generated credentials (.gitignored)

/opt/timetiles -> /opt/timetiles-src/deployment       # compat symlink
```

## Configuration Files

| File                           | Purpose               |
| ------------------------------ | --------------------- |
| `.env.production.example`      | Environment template  |
| `docker-compose.prod.yml`      | Service orchestration |
| `nginx/nginx.conf`             | Main nginx config     |
| `nginx/sites-enabled/app.conf` | Site config with SSL  |
| `nginx/proxy-headers.conf`     | Shared proxy headers  |

## Environment Variables

Key variables in `.env.production`:

| Variable            | Description                                     |
| ------------------- | ----------------------------------------------- |
| `DB_USER`           | PostgreSQL username (default: `timetiles_user`) |
| `DB_PASSWORD`       | PostgreSQL password (required)                  |
| `DB_NAME`           | Database name (default: `timetiles`)            |
| `PAYLOAD_SECRET`    | CMS encryption key (auto-generated)             |
| `DOMAIN_NAME`       | Your domain (e.g., `app.example.com`)           |
| `LETSENCRYPT_EMAIL` | Email for SSL notifications                     |

## Docker bridge and host firewall

Compose names the Linux bridge `br-timetiles` so firewall rules can match it after network recreation. If the name is taken, choose a free `DOCKER_BRIDGE_NAME` (up to 15 bytes) in `.env.production`. Keep `DOCKER_NETWORK_SUBNET` aligned with the scraper firewall rule.

When migrating from an automatically named bridge, schedule downtime. Check that the new name is free and keep upstream filtering in place. On a Git-based installation, run `./timetiles down` with the old configuration, then run `./timetiles update` to install the new release and start the stack. This recreates the network and keeps named volumes. Verify the bridge with `ip link show br-timetiles` (or your chosen name), check `./timetiles status` and confirm web and scraper access. To roll back, bring the stack down, restore the previous Compose and firewall configuration, then bring it back up.

## Backup System

Uses restic for encrypted, deduplicated backups.

```bash
./timetiles backup              # Full backup (db + uploads)
./timetiles backup --offsite    # Include S3 offsite sync
./timetiles backup list         # Show snapshots
./timetiles backup prune        # Apply retention policy
./timetiles restore latest      # Restore newest db and uploads snapshots
```

Configuration in `.env.production`:

- `RESTIC_PASSWORD` - Encryption key (auto-generated)
- `RESTIC_REPOSITORY` - Local repo path
- `RESTIC_OFFSITE_REPOSITORY` - S3 URL (optional)

## Deployment Tests

Run `make test-deploy-unit` from the repository root for non-destructive unit tests.
Use `make test-deploy` for the full suite in a disposable Lima VM.

Integration tests exercise backup/restore and change application data: never run
them against production. `make test-deploy-integration` and `make test-deploy-ci`
require an already provisioned disposable stack; they do not set one up automatically.

On a dedicated disposable Ubuntu host or CI runner, prepare that stack explicitly:

```bash
DEPLOYMENT_TEST_DISPOSABLE=1 deployment/tests/helpers/setup-test-env.sh
make test-deploy-ci
```

Setup replaces `.env.production`, deletes existing backup data and Compose volumes,
and rewrites test configuration. The flag acknowledges those destructive operations;
it does not isolate Docker or make an existing production checkout safe. CI and the
Lima harness set it only for their disposable environments.

## Troubleshooting

### PostgreSQL Connection Issues

The kartoza/postgis image requires TCP connections:

```bash
# Use -h localhost to force TCP
pg_isready -h localhost -U timetiles_user -d timetiles
```

### Database Outside the Volume

Installations created before `DATADIR` was set in `docker-compose.prod.yml` keep the
database in the postgres container's writable layer. `up`, `down`, `restart` and
`update` refuse to run there, because recreating the container deletes the database.
Take a backup, or confirm the data is disposable, then reset:

```bash
TIMETILES_DISCARD_CONTAINER_DB=1 timetiles down
docker volume rm timetiles_postgres_data
timetiles up
timetiles create-admin you@example.com
```

### SSL Certificate Issues

Self-signed certificates are generated automatically as fallback. For Let's Encrypt:

1. Ensure DNS points to your server: `dig your-domain.com`
2. Run: `timetiles ssl`
3. Verify: `timetiles check` (SSL section)

### Container Health

```bash
timetiles status   # Quick check
timetiles check    # Full verification
timetiles logs     # View all logs
```

## Scraper Runner (Optional)

The scraper runner executes user-defined web scrapers in isolated Podman containers. It runs as a **systemd service** (not in Docker Compose) because it needs rootless Podman access on the host.

### Why not in docker-compose?

The runner spawns scraper containers by shelling out to the **`podman` CLI** (`podman run`, `podman stop`, `podman unshare rm -rf`) — not by talking to the Podman API socket. `apps/timescrape/Dockerfile` is a `node:24-slim` image with no Podman in it, so containerizing the runner leaves those calls with no binary to find, and mounting `podman.sock` into it does nothing because nothing reads the socket. Running it as a systemd service under the `timetiles` user is the only working shape, and it preserves rootless isolation.

### How it connects

The web app reaches the runner via `SCRAPER_RUNNER_URL` (typically `http://host.docker.internal:4000`), and `worker-ingest` is the container that actually calls it. The runner authenticates requests using a shared `SCRAPER_API_KEY`.

That call is container → host, so it lands in the host's `INPUT` chain rather than the `FORWARD` chain Docker manages, and `ufw default deny incoming` (bootstrap step 03) drops it unless a rule allows it. Step 13 adds `ufw allow from $DOCKER_NETWORK_SUBNET to any port 4000 proto tcp` — scoped to the compose bridge subnet so the runner is not exposed to the LAN — and then verifies it by probing the runner from inside `worker-ingest`, since the runner's own loopback health check never crosses the firewall and so cannot detect this.

### Enabling scrapers

During bootstrap, set `SKIP_SCRAPER=false` in your bootstrap config. This runs step 13 which:

1. Installs Podman (rootless)
2. Builds base images (`timescrape-python`, `timescrape-node`)
3. Creates the `scraper-sandbox` network and fences the Podman user off from private addresses (public internet only). Without an active ufw the step fails, unless `SKIP_FIREWALL=true` says the firewall is managed externally
4. Mounts a size-capped tmpfs at `/tmp/timescrape/runs` for checkouts and run output, and installs the runner as a systemd service that requires it
5. Generates and configures `SCRAPER_API_KEY`

For manual setup, see `apps/timescrape/docs/SETUP.md`.

### Backup considerations

Scraper run history and metadata are stored in PostgreSQL and included in database backups. Container execution data is ephemeral — it's discarded after each run completes.

### Commands

```bash
timetiles logs --scraper # View runner logs (journalctl)
timetiles status         # Includes runner health if configured
timetiles check          # Includes Podman, base images, sandbox network checks
timetiles update         # Updates runner + base images alongside main app
```

## All-in-One Image

For demos or small deployments. Does **not** include the scraper runner (requires Podman, which can't run inside Docker).

```bash
docker run -d -p 80:80 -p 443:443 \
  -e POSTGRES_PASSWORD=your-password \
  -e PAYLOAD_SECRET=your-secret \
  -e EMAIL_DISABLED=true \
  -v timetiles-data:/data \
  ghcr.io/jfilter/timetiles:latest-allinone
```

The app refuses to start without mail settings. `EMAIL_DISABLED=true` runs without outgoing mail; for mail, set `EMAIL_SMTP_HOST` and `EMAIL_FROM` instead.

See `allinone/` for details.
