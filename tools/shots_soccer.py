#!/usr/bin/env python3
"""승부차기 단계별 스크린샷 + 겹침 측정 (모바일 390x844 / 데스크톱 1280)."""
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


def box(page, sel):
    el = page.query_selector(sel)
    if not el:
        return None
    return el.bounding_box()


def overlap(a, b):
    if not a or not b:
        return None
    x = min(a["x"] + a["width"], b["x"] + b["width"]) - max(a["x"], b["x"])
    y = min(a["y"] + a["height"], b["y"] + b["height"]) - max(a["y"], b["y"])
    if x > 0 and y > 0:
        return round(x * y, 1)
    return 0


def report(page, label):
    ball = box(page, "#soccerBall")
    label_ = box(page, "#soccerPitchLabel")
    keeper = box(page, "#soccerKeeperFig")
    goal = box(page, "#soccerGoal")
    print(f"--- {label}")
    print("  goal", goal)
    print("  ball", ball)
    print("  keeper", keeper)
    print("  pitch-label", label_)
    print("  ball×label overlap area:", overlap(ball, label_))
    print("  ball×keeper overlap area:", overlap(ball, keeper))
    if ball and goal:
        print("  ball bottom vs goal bottom:", round(ball["y"] + ball["height"] - (goal["y"] + goal["height"]), 1))


httpd, base = serve(ROOT)
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for name, vp, mobile in (("mobile", {"width": 390, "height": 844}, True), ("desktop", {"width": 1280, "height": 900}, False)):
            ctx = b.new_context(viewport=vp, device_scale_factor=2, is_mobile=mobile, has_touch=mobile)
            p = ctx.new_page()
            p.goto(base, wait_until="networkidle")
            p.click('[data-game="soccer"]')
            p.fill("#soccerKicker", "민수")
            p.fill("#soccerKeeper", "지훈")
            p.click("#soccerStart")
            p.wait_for_selector("#soccerCurtain:not([hidden])")
            p.wait_for_timeout(500)
            p.screenshot(path=str(OUT / f"soccer-1-wait-{name}.png"))
            report(p, f"{name} 대기(커튼)")
            p.click("#soccerCurtainBtn")
            p.wait_for_selector("#soccerPick:not([hidden])")
            p.wait_for_timeout(400)
            p.screenshot(path=str(OUT / f"soccer-2-pick-{name}.png"))
            p.click('#soccerDirs button[data-dir="left"]')
            p.wait_for_timeout(300)
            p.screenshot(path=str(OUT / f"soccer-3-picked-{name}.png"))
            p.click("#soccerPass")
            p.wait_for_selector("#soccerCurtain:not([hidden])")
            p.click("#soccerCurtainBtn")
            p.click('#soccerDirs button[data-dir="right"]')
            p.click("#soccerPass")
            p.wait_for_timeout(1800)
            p.screenshot(path=str(OUT / f"soccer-4-result-{name}.png"))
            report(p, f"{name} 결과(골)")
            ctx.close()
        b.close()
finally:
    httpd.shutdown()
