# Incluir somente nos testes locais. Evitar execução contra um daemon remoto.
if [ -n "${DOCKER_CONTEXT:-}" ] || [ -z "${DOCKER_HOST:-}" ]; then
  endpoint="$(docker context inspect --format '{{.Endpoints.docker.Host}}')"
else
  endpoint="$DOCKER_HOST"
fi
case "$endpoint" in
  unix://*) ;;
  *) echo 'Use o socket de um Docker local.' >&2; exit 1 ;;
esac
