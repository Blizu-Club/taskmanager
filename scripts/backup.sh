#!/bin/sh
# Резервная копия трекера: база (задачи, пользователи, история, чат) и вложения.
# Запуск из папки проекта на сервере:   sh scripts/backup.sh
# Раз в сутки через cron — см. README, раздел «Резервные копии».
# Копии лежат в папке backups/ (в git не попадают), старше KEEP_DAYS дней удаляются.
set -eu

cd "$(dirname "$0")/.."
KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p backups

file="backups/tasktracker-$(date +%Y-%m-%d_%H-%M).sql.gz"
# pg_dump выполняется внутри контейнера db, его пароль и имя базы берутся оттуда же.
# Пишем во временный файл: если копия оборвётся, неполный файл не будет выглядеть готовым.
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' \
  | gzip > "$file.part"
mv "$file.part" "$file"
chmod 600 "$file" # внутри хеши паролей — читать может только владелец

# Вложения не меняются после загрузки, поэтому докладываем только новые.
# Удалённые из трекера файлы остаются в копии.
mkdir -p backups/uploads
docker compose exec -T backend sh -c 'cd /data/uploads && ls' | tr -d '\r' | while read -r id; do
  [ -f "backups/uploads/$id" ] && continue
  docker compose exec -T backend cat "/data/uploads/$id" < /dev/null > "backups/uploads/$id.part"
  mv "backups/uploads/$id.part" "backups/uploads/$id"
done
chmod 700 backups/uploads

find backups -name 'tasktracker-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) готово: $file ($(du -h "$file" | cut -f1))"
