FROM ubuntu:24.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y sudo zsh git curl wget ca-certificates openssh-client build-essential python3 python3-pip python3-venv nano vim unzip zip jq less procps iproute2
COPY --from=node:22-bookworm-slim /usr/local /usr/local
# same user, id and home as the GitHub runner, so shared files keep their owner
RUN useradd -m -u 1001 -s /usr/bin/zsh runner && echo 'runner ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/runner
RUN for p in zsh-autosuggestions zsh-syntax-highlighting; do git clone --depth 1 https://github.com/zsh-users/$p /home/runner/.zsh-plugins/$p; done && chown -R runner:runner /home/runner
USER runner
