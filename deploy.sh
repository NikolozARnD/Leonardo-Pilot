#!/usr/bin/env bash
# Usage: ./deploy.sh         (GPU server with GenAI network)
#        ./deploy.sh --cpu   (CPU server, no GenAI, no GPU)
set -euo pipefail

echo "==> Pulling latest code from GitHub..."
git pull origin main

if [ "${1:-}" = "--cpu" ]; then
  COMPOSE_FILES="-f docker-compose.yml -f docker-compose.cpu.yml"
  echo "==> CPU mode (no GPU, no GenAI network)"
else
  COMPOSE_FILES="-f docker-compose.yml"
  echo "==> GPU mode (full stack with GenAI network)"
fi

echo "==> Stopping existing containers..."
docker compose $COMPOSE_FILES down

echo "==> Building and starting containers..."
docker compose $COMPOSE_FILES up --build -d

echo "==> Waiting 10 seconds for services to start..."
sleep 10

echo "==> Running DB migration..."
docker compose exec leonardo-backend bash -c "USE_DB=1 DATABASE_URL=postgresql+psycopg2://\${POSTGRES_USER:-leonardo}:\${POSTGRES_PASSWORD:-leonardo}@leonardo-postgres:5432/\${POSTGRES_DB:-leonardo} python -m backend.app.scripts.migrate_db"

echo "==> Current container status:"
docker compose ps
