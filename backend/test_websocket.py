import asyncio
import sys
import json
import websockets

async def test():
    since = int(sys.argv[1])
    url = f"ws://127.0.0.1:8000/ws?matchId=demo&since={since}"

    async with websockets.connect(url) as ws:
        print("Connected successfully!")
        for _ in range(2):
            message = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
            print("Received:", message.get("type"), "| Sequence:", message.get("seq"))

asyncio.run(test())
