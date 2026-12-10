#!/usr/bin/env python3
"""승부차기 새 흐름 단계별 스크린샷 (모바일 390x844 / 데스크톱 1280)."""
import functools, sys, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "_shots"
OUT.mkdir(parents=True, exist_ok=True)


def serve(d):
    h = functools.partial(SimpleHTTPRequestHandler, directory=str(d))
    s = ThreadingHTTPServer(("127.0.0.1", 0), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_address[1]}/"


def bbox(page, sel):
    el = page.query_selector(sel)
    return el.bounding_box() if el else None


def ov(a, b):
    if not a or not b:
        return None
    x = min(a["x"] + a["width"], b["x"] + b["width"]) - max(a["x"], b["x"])
    y = min(a["y"] + a["height"], b["y"] + b["height"]) - max(a["y"], b["y"])
    return round(x * y, 1) if (x > 0 and y > 0) else 0


def report(page, label):
    ball = bbox(page, "#soccerBall")
    lab = bbox(page, "#soccerPitchLabel")
    keeper = bbox(page, "#soccerKeeperFig")
    print(f"--- {label}")
    print("  ball×label:", ov(ball, lab), " ball×keeper:", ov(ball, keeper))
    for z in ("left", "center", "right"):
        zl = bbox(page, f'#soccerGoal .goal-zone[data-zone="{z}"] .zone-label')
        print(f"  ball×zone-label({z}):", ov(ball, zl), " keeper×zone-label:", ov(keeper, zl))


httpd, base = serve(ROOT)
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for name, vp, mob in (("mobile", {"width": 390, "height": 844}, True),
                              ("desktop", {"width": 1280, "height": 900}, False)):
            ctx = b.new_context(viewport=vp, device_scale_factor=2, is_mobile=mob, has_touch=mob)
            p = ctx.new_page()
            errs = []
            p.on("pageerror", lambda e: errs.append(str(e)))
            p.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
            p.goto(base, wait_until="networkidle")
            p.click('[data-game="soccer"]')
            p.fill("#soccerKicker", "민수")
            p.fill("#soccerKeeper", "지훈")
            p.click("#soccerStart")
            p.wait_for_selector("#soccerCurtain:not([hidden])")
            p.wait_for_timeout(400)
            p.screenshot(path=str(OUT / f"v2-1-wait-{name}.png"))
            report(p, f"{name} ① 커튼")
            p.click("#soccerCurtainBtn")
            p.wait_for_selector("#soccerPick:not([hidden])")
            p.click('#soccerDirs button[data-dir="left"]')
            p.wait_for_timeout(300)
            p.screenshot(path=str(OUT / f"v2-2-kickpick-{name}.png"))
            p.click("#soccerPass")
            p.wait_for_selector("#soccerCurtain:not([hidden])")
            p.click("#soccerCurtainBtn")
            p.wait_for_selector("#soccerPick:not([hidden])")
            print("  keeper pick 화면 sel 버튼 수:", len(p.query_selector_all("#soccerDirs button.sel")))
            p.click('#soccerDirs button[data-dir="left"]')   # 같은 방향 → 선방
            p.wait_for_selector("#soccerReveal:not([hidden])")
            p.wait_for_timeout(300)
            p.screenshot(path=str(OUT / f"v2-3-reveal-{name}.png"))
            print("  reveal 화면 sel 버튼 수:", len(p.query_selector_all("#soccerDirs button.sel")),
                  " 공 클래스:", p.get_attribute("#soccerBall", "class"),
                  " 장갑 클래스:", p.get_attribute("#soccerKeeperFig", "class"))
            report(p, f"{name} ③ 결과공개 대기")
            p.click("#soccerRevealBtn")
            p.wait_for_selector("#soccerCount:not([hidden])")
            p.wait_for_timeout(1200)
            p.screenshot(path=str(OUT / f"v2-4-count-{name}.png"))
            print("  카운트다운 중 공:", p.get_attribute("#soccerBall", "class"),
                  " 장갑:", p.get_attribute("#soccerKeeperFig", "class"),
                  "숫자:", p.inner_text("#soccerCountNum"))
            report(p, f"{name} ④ 카운트다운")
            p.wait_for_selector("#soccerResult:not([hidden])", timeout=8000)
            p.wait_for_timeout(400)
            p.screenshot(path=str(OUT / f"v2-5-save-{name}.png"))
            report(p, f"{name} ⑤ 선방 결과")
            print("  결과:", p.inner_text("#soccerResultName"), "/", p.inner_text("#soccerPitchLabel"))
            if errs:
                print("  ERR:", errs)
            ctx.close()
        b.close()
finally:
    httpd.shutdown()
