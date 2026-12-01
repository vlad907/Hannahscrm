#!/bin/sh
# Publish dist/ (built with `npm run build:pages`) to the gh-pages branch.
set -e
REMOTE=$(git remote get-url origin)
cd dist
touch .nojekyll
cp index.html 404.html
rm -rf .git
git init -q -b gh-pages
git add -A
git -c user.name="$(git -C .. config user.name)" -c user.email="$(git -C .. config user.email)" commit -q -m "Deploy demo to GitHub Pages"
git push -f "$REMOTE" gh-pages
rm -rf .git
echo "Deployed to gh-pages"
