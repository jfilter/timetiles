#!/usr/bin/env bats
# Render the production model with example values only. No running stack needed.

check_network() {
    set -o pipefail
    local dir="$BATS_TEST_DIRNAME/../.."
    local example="$dir/.env.production.example"
    if [[ $1 == legacy ]]; then
        grep -v '^DOCKER_BRIDGE_NAME=' "$example" >"$BATS_TEST_TMPDIR/legacy.env"
        example="$BATS_TEST_TMPDIR/legacy.env"
        shift
    fi
    env -i PATH="$PATH" HOME="$HOME" EMAIL_SMTP_HOST=mail.example.org "${@:3}" docker compose \
        --env-file "$example" -f "$dir/docker-compose.prod.yml" \
        config --no-env-resolution --format json |
        jq -e --arg bridge "$1" --arg subnet "$2" '
            (.services.nginx.networks | has("timetiles-network")) and
            (.networks["timetiles-network"] |
                .driver == "bridge" and
                .driver_opts["com.docker.network.bridge.name"] == $bridge and
                .ipam.config[0].subnet == $subnet)'
}

@test "production nginx uses a stable bridge and the scraper subnet" {
    check_network br-timetiles 172.16.238.0/24
}

@test "an older environment also gets the stable bridge" {
    check_network legacy br-timetiles 172.16.238.0/24
}

@test "operators can select a separate bridge and subnet" {
    check_network br-example 192.0.2.0/24 DOCKER_BRIDGE_NAME=br-example DOCKER_NETWORK_SUBNET=192.0.2.0/24
}
