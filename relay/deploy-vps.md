# Deploy the relay (+ TURN) on your own VPS

Assumes Ubuntu/Debian, a domain `relay.example.com` pointing at the VPS, and ports 80/443/3478 open.

## 1. Relay (WebSocket signalling)
```bash
sudo apt update && sudo apt install -y nodejs npm caddy
sudo mkdir -p /opt/mirrotex-relay && cd /opt/mirrotex-relay
# copy relay/server.js and relay/package.json here, then:
sudo npm i --omit=dev
sudo tee /etc/systemd/system/mirrotex-relay.service >/dev/null <<'UNIT'
[Unit]
Description=Mirrotex relay
After=network.target
[Service]
WorkingDirectory=/opt/mirrotex-relay
Environment=PORT=8080
ExecStart=/usr/bin/node server.js
Restart=always
User=nobody
[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl enable --now mirrotex-relay
# HTTPS/WSS with automatic certificate
echo 'relay.example.com { reverse_proxy localhost:8080 }' | sudo tee /etc/caddy/Caddyfile
sudo systemctl reload caddy
```
Check: `curl https://relay.example.com` → `{"name":"mirrotex-relay","ok":true,...}`

## 2. TURN (needed on strict mobile networks)
```bash
sudo apt install -y coturn
sudo tee -a /etc/turnserver.conf <<'CONF'
listening-port=3478
fingerprint
lt-cred-mech
user=mirrotex:CHANGE_THIS_PASSWORD
realm=relay.example.com
no-cli
CONF
sudo sed -i 's/#TURNSERVER_ENABLED=1/TURNSERVER_ENABLED=1/' /etc/default/coturn
sudo systemctl enable --now coturn
```
Open UDP+TCP 3478 and UDP 49152-65535 in the firewall.

## 3. Tell Mirrotex
Desktop app → More → Phone remote:
- Internet relay: `wss://relay.example.com`
- TURN: `turn:relay.example.com:3478,mirrotex,CHANGE_THIS_PASSWORD`

Then pair the phone again (the QR carries these settings).
