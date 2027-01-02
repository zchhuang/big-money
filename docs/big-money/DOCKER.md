# Run Big Money locally with Docker

Use this path for a local server that keeps its files between runs. For a
temporary budget with sample accounts and investments, use the
[one-command demo](../../README.md#try-the-demo) instead.

## Build from a release or branch

Install Git and Docker with Linux containers. Use a local Docker engine.
From the repository root in a POSIX shell, run the following command.
It sends the files committed at `HEAD` to Docker. Uncommitted edits, local
credentials and working data stay outside the build.

```sh
git archive HEAD | docker build --build-arg SKIP_TRANSLATIONS=true -f sync-server.Dockerfile -t big-money:local -
```

The image includes both the web app and the sync server. The build downloads
dependencies and uses the app's English source text. Omit the build argument
to fetch upstream translations too. The development Compose file at the
repository root starts only the web development environment.

## Start with an empty volume

Use a fresh volume name for this first run. The command below binds the app
to IPv4 loopback on port 5080. Leave the terminal open.

```sh
docker run --rm --name big-money-local \
  --publish 127.0.0.1:5080:5080 --env ACTUAL_PORT=5080 \
  --mount type=volume,source=big-money-local-data,target=/data \
  big-money:local
```

Open [Big Money](http://127.0.0.1:5080) and create the first account.
You can also check [server health](http://127.0.0.1:5080/health). Use invented
data to try it out. No bank keys are passed to the container. Keep the port
private and do not share the Docker network with untrusted containers.

Press Ctrl+C to stop. Running the same command again uses the same volume.
Removing the container leaves the named volume in place. A volume on the same
machine is **not a backup**. Review [backup and restore](BACKUP.md) and
[security guidance](../../SECURITY.md) before relying on a copy.

The image runs as user `actual` (UID 1001 by default). A new Docker volume
inherits the image's directory permissions. If you have an older volume
created by a root process, back it up and check ownership before migrating.
Never open the same data with two servers or point a test at a live volume.
