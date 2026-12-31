"""social/voice/lines.json 의 문장을 edge-tts 로 mp3 로 만든다. 결과: social/voice/out/<id>_<번호>.mp3"""
import asyncio, json, os, sys
import edge_tts

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')

async def main():
    cfg = json.load(open(os.path.join(HERE, 'lines.json'), encoding='utf-8'))
    voice, rate = cfg.get('voice', 'ko-KR-InJoonNeural'), cfg.get('rate', '+8%')
    os.makedirs(OUT, exist_ok=True)
    fail = 0
    for item in cfg['items']:
        for i, text in enumerate(item['lines']):
            path = os.path.join(OUT, f"{item['id']}_{i:02d}.mp3")
            for attempt in range(3):
                try:
                    await edge_tts.Communicate(text, item.get('voice', voice), rate=item.get('rate', rate)).save(path)
                    if os.path.getsize(path) > 1000:
                        break
                except Exception as e:  # 서버가 가끔 끊는다 — 세 번까지
                    print('retry', path, type(e).__name__, e)
                    await asyncio.sleep(2)
            else:
                fail += 1
            print(path, os.path.getsize(path) if os.path.exists(path) else 0)
    sys.exit(1 if fail else 0)

asyncio.run(main())
