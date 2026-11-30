# Driftsättning av Run4fun-API:et

API:et körs på **app01** (192.168.101.102) bredvid RoburformaAI, men som en egen tjänst:

| Del | Värde |
| --- | --- |
| Kod | `/opt/run4fun-api` (ägare `root:run4fun`), venv i `/opt/run4fun-api/venv` |
| Tjänst | `run4fun-api.service`, användare `run4fun`, `127.0.0.1:8002` |
| Hemligheter | `/etc/run4fun/api.env` (600, `run4fun`): `RUN4FUN_DB_HOST=192.168.101.106`, `_PORT`, `_NAME`, `_USER`, `_PASSWORD` |
| nginx | `/etc/nginx/sites-available/run4fun-api` → `sites-enabled`, certifikat från `/etc/healthchat/certs` |
| Databas | ext-db 192.168.101.106 (`db.andrix.se` pekar på den publika adressen där 3306 är stängd, därför LAN-adressen) |

Trafik utifrån kommer via **192.168.101.3** till port 443 (port 8000 används av annat och lyssnar inte för Run4fun). Där och i DNS måste `run4fun.andrix.se` peka på
app01, på samma sätt som `mcp.roburformaai.app`.

## Uppdatera koden

Från repots rot på en dator i nätverket:

```bash
cd api
tar --exclude=__pycache__ -czf - run4fun_api requirements.txt pyproject.toml deploy \
  | ssh root@192.168.101.102 'tar -xzf - -C /opt/run4fun-api \
      && /opt/run4fun-api/venv/bin/pip install -q -r /opt/run4fun-api/requirements.txt \
      && chown -R root:run4fun /opt/run4fun-api && chmod -R g+rX,o-rwx /opt/run4fun-api \
      && systemctl restart run4fun-api && systemctl is-active run4fun-api'
```

## Kontrollera

```bash
ssh root@192.168.101.102 'curl -s 127.0.0.1:8002/health; echo; \
  curl -sk --resolve run4fun.andrix.se:443:127.0.0.1 https://run4fun.andrix.se/health; echo; \
  journalctl -u run4fun-api -n 20 --no-pager'
```

`{"status":"ok"}` betyder att tjänsten lever och når databasen. Anrop utan RoburformaAI-nyckel ska ge 401.

## Databasschema

Schemat finns i `db/schema.sql` och kan köras om utan att något skrivs över:

```bash
ssh root@192.168.101.106 'mariadb run4fun' < db/schema.sql
```
