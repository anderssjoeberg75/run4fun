# Driftsättning av Run4fun-API:et

API:et körs på **app01** (192.168.101.102) bredvid RoburformaAI, men som en egen tjänst:

| Del | Värde |
| --- | --- |
| Kod | `/opt/run4fun-api` (ägare `root:run4fun`), venv i `/opt/run4fun-api/venv` |
| Tjänst | `run4fun-api.service`, användare `run4fun`, `127.0.0.1:8002` |
| Hemligheter | `/etc/run4fun/api.env` (600, `run4fun`): `RUN4FUN_DB_HOST=192.168.101.106`, `_PORT`, `_NAME`, `_USER`, `_PASSWORD` |
| nginx | `/etc/nginx/sites-available/run4fun-api` → `sites-enabled`, egen sajt på port 443 och 8000 (delas per namn med andra sajter) |
| Certifikat | eget självsignerat i `/etc/run4fun/certs` (proxyn på 192.168.101.3 har det betrodda certifikatet utåt) |
| Databas | ext-db 192.168.101.106 (`db.andrix.se` pekar på den publika adressen där 3306 är stängd, därför LAN-adressen) |

Trafik utifrån kommer via proxyn **192.168.101.3**, som skickar `run4fun.andrix.se` till app01 port 8000 precis som de andra sajterna; nginx väljer Run4fun-sajten på Host-namnet. Intern DNS (192.168.100.1) pekar `run4fun.andrix.se` på 192.168.101.3.

API:et är fristående: egen tjänst, systemanvändare, venv, databas och databasanvändare, nginx-sajt och certifikat. Det enda det delar med RoburformaAI är nginx-processen på app01 och att inloggningen görs med RoburformaAI-nyckeln.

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
