# Runner propio de GitHub Actions para el CI (etiqueta micros-local), en un contenedor de Docker.
# Ver .github/runner/README.md para armarlo, registrarlo y sacarlo.
FROM ubuntu:24.04

ARG RUNNER_VERSION=2.339.1
# El sha256 que publica GitHub en las notas de la versión (github.com/actions/runner/releases).
ARG RUNNER_SHA256=54f810059f43463d2caf9d57fec2fc04fab8f57fd207c6d77be57ff7f07ba11f

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git jq unzip openssl python3 docker.io sudo \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --shell /bin/bash runner

WORKDIR /home/runner
RUN curl -fsSL -o runner.tar.gz \
    "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz" \
  && echo "${RUNNER_SHA256}  runner.tar.gz" | sha256sum -c - \
  && tar xzf runner.tar.gz \
  && rm runner.tar.gz \
  && ./bin/installdependencies.sh \
  && chown -R runner:runner /home/runner

COPY --chown=runner:runner start.sh /home/runner/start.sh
USER runner
ENTRYPOINT ["/home/runner/start.sh"]
