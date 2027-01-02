#!/usr/bin/env bash
# Chép bản web Globetrace từ repo TravelRecap vào trang này. Chạy lại mỗi khi sửa web.
set -euo pipefail
cd "$(dirname "$0")"; SRC="${1:-../TravelRecap/web}"
[ -f "$SRC/js/app.js" ] || { echo "Không thấy $SRC" >&2; exit 1; }
rsync -a --delete "$SRC/" globetrace/; echo "Đã chép $(du -sh globetrace | cut -f1)"
