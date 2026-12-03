#!/bin/bash
# Puts this folder on GitHub (your account) and turns on GitHub Pages. Needs the gh CLI logged in.
set -e
cd "$(dirname "$0")"
NAME="${1:-hisob}"
[ -d .git ] || git init -q -b main
git add -A
git commit -qm "Hisob cabinet" || true
if ! git remote get-url origin >/dev/null 2>&1; then
  gh repo create "$NAME" --public --source . --push
else
  git push -u origin main
fi
OWNER=$(gh api user -q .login)
gh api -X POST "repos/$OWNER/$NAME/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null 2>&1 || true
echo "Готово: https://github.com/$OWNER/$NAME  ·  сайт: https://$OWNER.github.io/$NAME/"
