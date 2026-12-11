# Mirrotex relay

Small WebSocket server that lets the phone app reach your PC over the internet. It forwards signalling only;
video and input go peer-to-peer (WebRTC, encrypted) and every message is HMAC-signed, so the relay cannot read or forge anything.

Run anywhere that speaks WebSocket (a VPS, Fly.io, Render, Railway, Cloud Run…):

```bash
cd relay && npm i && PORT=8080 node server.js
# or: docker build -t mirrotex-relay . && docker run -p 8080:8080 mirrotex-relay
```

Put it behind HTTPS so clients use `wss://your-host`. Then set that URL in Mirrotex → Phone remote → Relay.
The default is `wss://relay.mirrotex.coderscircle.in`.
