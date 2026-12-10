#!/usr/bin/env bash
# Roda os testes do controle parental num Postgres local (não toca no servidor de verdade).
# Uso: PGHOST=/caminho/do/socket PGPORT=5432 ./supabase/testes/rodar.sh
set -euo pipefail
cd "$(dirname "$0")"
P="psql -U ${PGUSER:-postgres} -q"
$P -c "drop database if exists bag3r_teste" -c "create database bag3r_teste"
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f base_simulada.sql
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f ../migrations/20261210_controle_parental.sql 2>&1 | grep -v NOTICE || true
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f ../migrations/20261211_relatorio_alertas.sql 2>&1 | grep -v NOTICE || true
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f ../migrations/20261212_chamada_video.sql 2>&1 | grep -v NOTICE || true
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f ../migrations/20261213_permissoes.sql 2>&1 | grep -v NOTICE || true
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f ../migrations/20261214_correcoes.sql 2>&1 | grep -v NOTICE || true
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f ../migrations/20261215_filtro_permissoes.sql 2>&1 | grep -v NOTICE || true
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f ../migrations/20261216_consentimento.sql 2>&1 | grep -v NOTICE || true
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f ../migrations/20261217_aviso_pedido_amizade.sql 2>&1 | grep -v NOTICE || true
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f ../migrations/20261218_relogio_servidor.sql 2>&1 | grep -v NOTICE || true
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f ../migrations/20261219_responsaveis_por_filho.sql 2>&1 | grep -v NOTICE || true
$P -d bag3r_teste -v ON_ERROR_STOP=1 -f controle_parental.sql 2>&1 | grep -E "ok -|FALHOU|ERROR"
