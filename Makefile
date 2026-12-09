web/dist/index.html: web/index.html web/src/* web/vite.config.js web/node_modules/.package-lock.json web/public/atlas/index.bin $(wildcard web/public/atlas/*.bin)
	npm --prefix web run build

web/node_modules/.package-lock.json: web/package.json web/package-lock.json
	npm --prefix web ci --no-audit --no-fund

snapshot:
	python3 pipeline/export_static.py

.PHONY: start snapshot
start: web/dist/index.html
	python3 server.py
