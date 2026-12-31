"""Usage: RELAY_URL=https://x.onrender.com RELAY_TOKEN=... python3 agent.py PORT"""
import asyncio, json, os, secrets, sys
import aiohttp
from yarl import URL

RELAY = os.environ["RELAY_URL"].rstrip("/")
AUTH = {"x-relay-token": os.environ["RELAY_TOKEN"]}
PORT = int(sys.argv[1])
TID = secrets.token_urlsafe(18)
LOCAL = f"localhost:{PORT}"

async def pipe(src, dst):
    async for m in src:
        if m.type == aiohttp.WSMsgType.TEXT: await dst.send_str(m.data)
        elif m.type == aiohttp.WSMsgType.BINARY: await dst.send_bytes(m.data)
        else: break

async def serve(s, cid):
    async with s.ws_connect(f"{RELAY}/_data?c={cid}", headers=AUTH, max_msg_size=0, heartbeat=20) as up:
        q = json.loads((await up.receive(timeout=20)).data)
        headers = [(k, f"http://{LOCAL}" if k.lower() == "origin" and q["ws"] else v)
                   for k, v in q["headers"] if k.lower() != "host"] + [("Host", LOCAL)]
        url = URL(f"http://{LOCAL}{q['path']}", encoded=True)
        try:
            if q["ws"]:
                protos = [p.strip() for p in q["protocols"].split(",") if p.strip()]
                async with s.ws_connect(url, headers=headers, protocols=protos, max_msg_size=0) as local:
                    await up.send_json({"status": 101, "protocol": local.protocol})
                    tasks = [asyncio.create_task(pipe(up, local)), asyncio.create_task(pipe(local, up))]
                    await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                    for t in tasks: t.cancel()
                return

            async def body():
                async for m in up:
                    if m.type != aiohttp.WSMsgType.BINARY: return
                    yield m.data

            async with s.request(q["method"], url, headers=headers, allow_redirects=False,
                                 data=body() if q["body"] else None) as r:
                out = [(k, v.replace(f"http://{LOCAL}", "") if k.lower() == "location" else v)
                       for k, v in r.headers.items()]
                await up.send_json({"status": r.status, "headers": out})
                async for chunk in r.content.iter_any():
                    await up.send_bytes(chunk)
                await up.send_str("EOF")
        except aiohttp.ClientError:
            if not up.closed: await up.send_json({"status": 502, "headers": []})

async def main():
    print(f"{RELAY}/t/{TID}", flush=True)
    timeout = aiohttp.ClientTimeout(total=None, sock_connect=15)
    async with aiohttp.ClientSession(timeout=timeout, auto_decompress=False,
                                     cookie_jar=aiohttp.DummyCookieJar()) as s:
        live = set()
        while True:
            try:
                async with s.ws_connect(f"{RELAY}/_control?id={TID}", headers=AUTH, heartbeat=20) as ws:
                    async for m in ws:
                        t = asyncio.create_task(serve(s, json.loads(m.data)["open"]))
                        live.add(t); t.add_done_callback(live.discard)
            except (aiohttp.ClientError, asyncio.TimeoutError) as e:
                print("relay unreachable:", type(e).__name__, file=sys.stderr, flush=True)
            await asyncio.sleep(3)

asyncio.run(main())
