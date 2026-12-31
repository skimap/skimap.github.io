# Setting up the live group server

This puts the small "live group dots" server on your Oracle Cloud VM, so friends can see each other on the map. The same server hands out the weather forecast of the sun view: it asks Open-Meteo, or our own copy of it ([setup-weather.md](setup-weather.md)), once an hour per ski area, for everyone. It is optional: until you finish step 9, the website does not show any group feature.

What you will have at the end: a tiny Python program (no extra packages) that listens only on the VM itself, and a web server in front of it, which gets a free HTTPS certificate automatically. **The live site uses nginx** (the part "If nginx already uses ports 80 and 443" under step 7); steps 4 and 7 with Caddy are for a fresh VM with nothing on ports 80 and 443. The site's address for it will be `https://live.siterkep.hu`.

You need: the VM running Ubuntu 22.04 or 24.04, its public IP address, SSH access to it, and access to wherever your domain's DNS is managed. Commands marked "on the VM" go into an SSH session; the ones marked "on your computer" go into a terminal in the project folder.

## 1. Point `live.siterkep.hu` at the VM (DNS)

At the company that hosts your DNS (where you manage `siterkep.hu`), add a record:

- Type: `A`
- Name / host: `live` (some panels want the full `live.siterkep.hu`)
- Value: the VM's public IP address (shown in the Oracle console under Compute, Instances)
- Proxy status: **DNS only** (the grey cloud), not "Proxied" (the orange cloud). Your `siterkep.hu` DNS is a Cloudflare zone (see `docs/setup-r2.md`), which turns the orange cloud on by default, so switch it off for this record. Why: Caddy has to get its own HTTPS certificate, Cloudflare must not see the group members' positions, and the server has to see the real client IPs for its limits.
- TTL: leave the default

Check (on your computer, may take a few minutes to start working):

```
nslookup live.siterkep.hu
```

It must print the VM's own IP address. If it prints a different address (Cloudflare's), the cloud is still orange: switch it to grey (DNS only). Caddy cannot get a certificate until this works.

## 2. Open ports 80 and 443 in Oracle Cloud

In the Oracle console: Networking, Virtual cloud networks, your VCN, the subnet your VM uses, its Security List, Add Ingress Rules. Add two rules (or one for each port):

- Source CIDR: `0.0.0.0/0`
- IP protocol: TCP
- Destination port: `80`, and again with `443`

## 3. Open the ports on the VM itself (iptables)

Oracle's Ubuntu images also block ports 80 and 443 in the VM's own firewall, even after the security list is opened. So this step is needed too. On the VM:

```
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

The first two lines allow the ports now; the last makes them survive a reboot. If `netfilter-persistent` is not found, run `sudo DEBIAN_FRONTEND=noninteractive apt install -y iptables-persistent` (it may otherwise ask "save current rules?"; answer Yes) and then the `save` line again.

Check: `sudo iptables -L INPUT -n --line-numbers` should list `tcp dpt:80` and `tcp dpt:443` with ACCEPT, above the final REJECT line.

## 4. Install Caddy (on the VM)

This is Caddy's official apt repository:

```
sudo apt update
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg
sudo chmod o+r /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install -y caddy
```

Check: `systemctl status caddy` shows "active (running)". (Press `q` to leave.)

## 5. Create the service user and copy the server

On the VM:

```
sudo useradd --system --no-create-home --shell /usr/sbin/nologin skimap
sudo mkdir -p /opt/skimap-live
sudo chown $USER /opt/skimap-live
```

On your computer, in the project folder (replace `ubuntu@VM_IP` with your login and the VM's IP; add `-i path/to/your-key` if you use a key file):

```
scp -r live ubuntu@VM_IP:/opt/skimap-live/
```

Check (on the VM): `ls /opt/skimap-live/live` lists `__init__.py`, `errors.py`, `forecast.py`, `server.py`, `status.py` and `deploy`.

## 6. Install and start the service (on the VM)

```
sudo cp /opt/skimap-live/live/deploy/skimap-live.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now skimap-live
```

Check:

```
systemctl status skimap-live
curl http://127.0.0.1:8787/health
```

The first shows "active (running)", the second prints `ok`.

## 7. Give Caddy its configuration (on the VM)

```
sudo cp /opt/skimap-live/live/deploy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Caddy now asks Let's Encrypt for a certificate on its own. This needs steps 1 to 3 to be working. If something is off, `sudo journalctl -u caddy -n 50` says what.

### If nginx already uses ports 80 and 443 (instead of steps 4 and 7)

If the VM already runs nginx (for example a game-server panel), Caddy cannot start: `systemctl status caddy` says `bind: address already in use`. Use the existing nginx instead; the other sites on it are not touched. Skip steps 2 and 3 if those sites are already reachable from outside.

```
sudo systemctl disable --now caddy            # only if you installed it in step 4
sudo apt install -y certbot python3-certbot-nginx
sudo cp /opt/skimap-live/live/deploy/nginx-live.conf /etc/nginx/sites-available/live.siterkep.hu
sudo ln -s /etc/nginx/sites-available/live.siterkep.hu /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d live.siterkep.hu
```

`nginx -t` must say "syntax is ok" before the reload. The DNS record from step 1 must already point at the VM, or certbot cannot get the certificate. Certbot adds the HTTPS part to the file and renews the certificate on its own.

**One line by hand after certbot.** It moves everything into the HTTPS block and makes a new short block for port 80, which has no `access_log off;`: nginx would write the internet address of everybody who comes over plain http into its log. Open the file, and in the `server {` block that says `listen 80;` put `access_log off;` on a line of its own. In the block that says `listen 443 ssl` you can also add `add_header Strict-Transport-Security "max-age=31536000" always;`, which tells browsers to use only https here.

```bash
sudo nano /etc/nginx/sites-available/live.siterkep.hu
```
```bash
sudo nginx -t && sudo systemctl reload nginx
```

 The "Add your day" server (`docs/setup-day.md`) reuses this nginx file: its `location /day/` block goes into the HTTPS server block certbot creates here. The supplied file writes no access log and keeps proxy errors out of nginx's error log, so the Caddy log check under "What is stored" does not apply.

## 8. Check it from the outside

On your computer:

```
curl https://live.siterkep.hu/health
```

It should print `ok`. If it hangs, the problem is almost always step 2 or 3 (a blocked port); if the certificate fails, it is step 1 (DNS not yet pointing at the VM).

## 9. Tell the website where the server is

On GitHub, in the repository: Settings, Secrets and variables, Actions, the Variables tab, New repository variable:

- Name: `LIVE_URL`
- Value: `https://live.siterkep.hu`

(It is a variable, not a secret; it is a public address.)

## 10. Redeploy the site

Repository, Actions, "Deploy to GitHub Pages", Run workflow. When it finishes, the site shows the Group button.

## Updating the server

On the VM, once the day server's checkout exists ([setup-day.md](setup-day.md), step 2):

```bash
sudo bash /opt/skimap-src/day/deploy/update.sh
```

It updates both servers together; more in [operations.md](operations.md). A VM without the day server takes the files by hand: `scp -r live ubuntu@VM_IP:/opt/skimap-live/` on your computer, then `sudo systemctl restart skimap-live` on the VM. Always copy the whole folder: `server.py` alone does not start without the others. Restarting forgets all running groups and the meeting point in memory, but the phones carry on by themselves: within about 15 seconds their next update recreates the group under the same invite link, and everyone reappears (a meeting point has to be set again). (This works for 12 hours after a server start; after that, an unknown group really has ended.)

If the site is ever served from another address, edit `Environment=LIVE_ORIGINS=...` in `/etc/systemd/system/skimap-live.service` (comma-separated), then `sudo systemctl daemon-reload && sudo systemctl restart skimap-live`.

## The shared forecast

Check it from your computer:

```
curl "https://live.siterkep.hu/forecast?lat=47.2&lon=12.7&elev=1800" | head -c 80
```

It should start with `{"age":`. With our own copy ([setup-weather.md](setup-weather.md)) what follows is only for the times when that is down. The VM must be able to reach `api.open-meteo.com` on port 443. If it answers `no_forecast`, Open-Meteo did not answer or a limit is reached; the server tries again after five minutes, and until then the phones ask Open-Meteo themselves. Until this server is updated the phones do that too, so nothing breaks in the meantime.

The server stops itself at 300 new forecasts a minute, 4,000 an hour and 9,000 a day, which is below Open-Meteo's free limits (also the 300,000 a month), and at 120 an hour for one internet address. Asking again for an area someone already looked at in the last hour costs nothing. The free use is for sites without advertising or subscriptions, and it needs the credit the app shows.

## Which lifts and slopes are open

Check it from your computer:

```
curl "https://live.siterkep.hu/status?resort=at/hintertux" | head -c 80
```

It should start with `{"open":`. The VM must be able to reach `liftradar.eu` on port 443. The server asks [LiftRadar](https://liftradar.eu/api) for a file at most once an hour for everyone, and only when somebody looks at that resort; LiftRadar itself reads the resorts about three times a day. While it does not answer, the last answer of the past day stands in, with its own time. Until this server is updated the app shows nothing about it.

## Removing it

On the VM:

```
sudo systemctl disable --now skimap-live
sudo rm /etc/systemd/system/skimap-live.service
sudo rm -r /opt/skimap-live
```

Then delete the `LIVE_URL` variable on GitHub and re-run the deploy workflow, so the feature disappears from the site. You can also remove the DNS record, and the Caddy block from `/etc/caddy/Caddyfile`.

## What is stored

Nothing on disk. Groups, names and positions live in the program's memory only, and a restart erases them (phones recreate their group on their next update). A position is forgotten 10 minutes after its last update, and a whole group 12 hours after its last update. A meeting point and each member's ETA (in seconds) live in memory too; the point is forgotten 3 hours after it was set. Where a group splits up to meet again, the way that a member chose and when they are expected are kept as long as the meeting point, so that a phone in a pocket does not make them disappear; their position still goes after 10 minutes. Forecasts are in memory for 6 hours, what is open for a day, and the internet address that asked for a new one of either for an hour. The server writes no access log. Caddy writes no access log by default either, but it does log proxy errors (for example while the app restarts), and those lines hold the request path (which includes the group id) and the client IP. The supplied Caddyfile sets `log { output discard }` for the site. That certainly discards the site's access log; whether it also silences the proxy-error lines could not be checked here, because Caddy was not available to test with. So check it once after installing:

```
sudo systemctl stop skimap-live; curl -s -o /dev/null -X POST https://live.siterkep.hu/g/AAAAAAAAAAAAAAAAAAAAAA; sudo systemctl start skimap-live
sudo journalctl -u caddy --since "5 min ago" | grep "/g"
```

(The first line stops the app for a moment, so Caddy has to log a proxy error for that request.) If the second command prints nothing, nothing is kept. If it prints lines containing `/g/`, add this block at the very top of `/etc/caddy/Caddyfile`, above the site, then run `sudo caddy validate --config /etc/caddy/Caddyfile` and `sudo systemctl reload caddy`:

```
{
	log default {
		exclude http.log.error
	}
}
```

Caddy's own runtime messages (startup, certificates) stay in the journal either way, and they hold no names or positions. The service is limited to 128 MB of memory.
