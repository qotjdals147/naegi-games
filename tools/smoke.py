#!/usr/bin/env python3
"""계산/내기 미니게임 스모크 테스트.

사용: python3 tools/smoke.py http://127.0.0.1:8787/ [--shots out_dir]
6게임을 모바일(390x844)에서 실제로 플레이하고, JS 오류·가로 오버플로를 검사한다.
"""
import argparse
import functools
import sys
import threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

from playwright.sync_api import sync_playwright

ERRORS = []


def serve(directory):
    handler = functools.partial(SimpleHTTPRequestHandler, directory=directory)
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, f"http://127.0.0.1:{port}/"


def watch(page):
    page.on("console", lambda m: ERRORS.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: ERRORS.append(f"pageerror: {e}"))


def overflow(page, label):
    v = page.evaluate(
        "() => ({sw: document.documentElement.scrollWidth, iw: window.innerWidth,"
        " bw: document.body.scrollWidth})"
    )
    if v["sw"] > v["iw"] + 1 or v["bw"] > v["iw"] + 1:
        return f"[overflow] {label}: scrollWidth={v['sw']} body={v['bw']} innerWidth={v['iw']}"
    return None


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


def play_ladder(page):
    page.click('[data-game="ladder"]')
    check(page.is_visible("#view-ladder"), "ladder view")
    page.wait_for_selector("#ladderPlayers input")
    page.fill("#ladderPlayers input >> nth=0", "성민")
    page.click("#ladderStart")
    page.wait_for_selector("#ladderPlay:not([hidden])")
    page.click("#ladderRunBtns .big-btn")
    page.wait_for_function(
        "() => document.querySelectorAll('#ladderResults .result-row').length >= 4", timeout=15000
    )
    rows = page.query_selector_all("#ladderResults .result-row")
    check(len(rows) == 4, f"ladder result rows {len(rows)}")
    wins = page.query_selector_all("#ladderResults .result-row.win")
    check(len(wins) == 1, f"ladder winners {len(wins)}")
    return "ladder: 4명 전체 출발, 계산 1명"


def play_roulette(page):
    page.click('[data-home]:visible')
    page.click('[data-game="roulette"]')
    page.wait_for_selector("#roulettePlayers input")
    page.click("#rouletteStart")
    page.wait_for_selector("#roulettePlay:not([hidden])")
    page.click("#rouletteSpin")
    page.wait_for_selector("#rouletteResult.win", timeout=15000)
    txt = page.inner_text("#rouletteResult")
    check("당첨" in txt, f"roulette result text {txt!r}")
    page.click("#rouletteAgain")
    check(page.inner_text("#rouletteResult") == "룰렛을 돌려 주세요", "roulette reset")
    page.click("#rouletteSpin")
    page.wait_for_selector("#rouletteResult.win", timeout=15000)
    return "roulette: 회전 종료 후 당첨 발표, 다시 돌리기"


def play_finger(page):
    page.click('[data-home]:visible')
    page.click('[data-game="finger"]')
    page.wait_for_selector("#fingerStage")
    for _ in range(3):
        page.click("#fingerAdd")
    page.wait_for_selector("#fingerResult:not([hidden])", timeout=8000)
    txt = page.inner_text("#fingerResult")
    check("당첨" in txt, f"finger result {txt!r}")
    check(page.inner_text("#fingerCount") == "3", "finger count 3")
    page.click("#fingerClear")
    check(page.query_selector("#fingerResult").is_hidden(), "finger cleared")
    for _ in range(3):
        page.click("#fingerAdd")
    page.wait_for_selector("#fingerResult:not([hidden])", timeout=8000)
    return "finger: 가상 손가락 3개 → 3초 카운트다운 → 당첨"


def play_bomb(page):
    page.click('[data-home]:visible')
    page.click('[data-game="bomb"]')
    page.wait_for_selector("#bombPlayers input")
    page.click("#bombStart")
    cells = page.query_selector_all("#bombGrid .bomb-cell")
    check(len(cells) == 8, f"bomb cells {len(cells)}")
    for _ in range(12):
        if page.is_visible("#bombResult"):
            break
        btn = page.query_selector("#bombGrid .bomb-cell:not(.safe):not(.boom):not(.taken)")
        if not btn:
            break
        btn.click()
        page.wait_for_timeout(60)
    check(page.is_visible("#bombResult"), "bomb result visible")
    txt = page.inner_text("#bombResult")
    check("당첨" in txt, f"bomb result {txt!r}")
    boom = page.query_selector_all("#bombGrid .bomb-cell.boom")
    check(len(boom) == 1, "one boom cell")
    return "bomb: 8칸 중 폭탄 → 당첨 발표"


def play_soccer(page):
    page.click('[data-home]:visible')
    page.click('[data-game="soccer"]')
    page.fill("#soccerKicker", "민수")
    page.fill("#soccerKeeper", "지훈")
    page.click("#soccerStart")
    page.wait_for_selector("#soccerCurtain:not([hidden])")
    page.click("#soccerCurtainBtn")
    page.wait_for_selector("#soccerPick:not([hidden])")
    page.click('#soccerDirs button[data-dir="left"]')
    page.wait_for_selector("#soccerPassWrap:not([hidden])")
    page.click("#soccerPass")
    page.wait_for_selector("#soccerCurtain:not([hidden])")
    page.click("#soccerCurtainBtn")
    page.wait_for_selector("#soccerPick:not([hidden])")
    page.click('#soccerDirs button[data-dir="left"]')  # 같은 방향 → 막힘 → 키커 계산
    # 골키퍼가 방향을 고르면 숫자/방향이 보이지 않는 가림 화면 + 결과 공개 버튼
    page.wait_for_selector("#soccerReveal:not([hidden])")
    check(page.query_selector("#soccerPick").is_hidden(), "soccer keeper pick hidden")
    check(len(page.query_selector_all("#soccerDirs button.sel")) == 0, "soccer no direction highlight")
    check(page.get_attribute("#soccerBall", "class") == "ball", "soccer ball not moved yet")
    page.click("#soccerRevealBtn")
    page.wait_for_selector("#soccerCount:not([hidden])")
    page.wait_for_timeout(1400)
    check(page.get_attribute("#soccerBall", "class") == "ball", "soccer ball hidden during countdown")
    check(page.get_attribute("#soccerKeeperFig", "class") == "keeper", "soccer keeper hidden during countdown")
    page.wait_for_selector("#soccerResult:not([hidden])", timeout=8000)
    txt = page.inner_text("#soccerResult")
    check("민수" in txt and "당첨" in txt, f"soccer result {txt!r}")
    check("win-kicker" in (page.get_attribute("#soccerResult", "class") or ""), "soccer save class")
    check("left" in (page.get_attribute("#soccerBall", "class") or ""), "soccer ball flew to left")
    page.click("#soccerAgain")
    page.wait_for_selector("#soccerCurtain:not([hidden])")
    # 2라운드: 골 → 골키퍼 계산
    page.click("#soccerCurtainBtn")
    page.click('#soccerDirs button[data-dir="right"]')
    page.click("#soccerPass")
    page.click("#soccerCurtainBtn")
    page.click('#soccerDirs button[data-dir="center"]')
    page.wait_for_selector("#soccerReveal:not([hidden])")
    page.click("#soccerRevealBtn")
    page.wait_for_selector("#soccerResult:not([hidden])", timeout=8000)
    txt = page.inner_text("#soccerResult")
    check("지훈" in txt and "당첨" in txt, f"soccer goal result {txt!r}")
    check("win-keeper" in (page.get_attribute("#soccerResult", "class") or ""), "soccer goal class")
    return "soccer: 선방→키커, 골→골키퍼 + 결과 공개 3초 카운트다운(방향 숨김)"


def play_nunchi(page):
    page.click('[data-home]:visible')
    page.click('[data-game="nunchi"]')
    page.wait_for_selector("#nunchiPlayers input")
    for i in range(4):
        page.fill(f"#nunchiPlayers input >> nth={i}", f"P{i+1}")
    page.click("#nunchiStart")
    picks = [1, 2, 3, 4]
    for p in picks:
        page.wait_for_selector("#nunchiCurtain:not([hidden])")
        page.click("#nunchiCurtainBtn")
        page.wait_for_selector("#nunchiPad:not([hidden])")
        page.click(f"#nunchiNums button >> nth={p-1}")
        # 선택 즉시 가림 화면: 고른 숫자가 화면에 남지 않아야 한다
        page.wait_for_selector("#nunchiCurtain:not([hidden])")
        check(page.query_selector("#nunchiPad").is_hidden(), "nunchi pad hidden right after pick")
        body = page.inner_text("#nunchiPlay")
        check(str(p) not in body.replace("1 ~ 8", ""), f"nunchi leaked chosen number {p}: {body!r}")
        check("선택 완료" in body, f"nunchi handoff screen missing: {body!r}")
        page.click("#nunchiCurtainBtn")
    page.wait_for_selector("#nunchiCurtain:not([hidden])")
    page.click("#nunchiCurtainBtn")  # 동시 공개
    page.wait_for_selector("#nunchiResult:not([hidden])", timeout=15000)
    txt = page.inner_text("#nunchiResult")
    check("P1" in txt and "당첨" in txt, f"nunchi result {txt!r}")
    return "nunchi: 선택 즉시 가림 화면 → 1·2·3·4 → 최소 숫자 P1 당첨"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("base", nargs="?", default="")
    ap.add_argument("--dir", default="")
    ap.add_argument("--shots", default="")
    args = ap.parse_args()
    httpd = None
    if args.dir:
        httpd, base = serve(args.dir)
    else:
        base = args.base
    base = base if base.endswith("/") else base + "/"
    shots = Path(args.shots) if args.shots else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  is_mobile=True, has_touch=True)
        page = ctx.new_page()
        watch(page)
        page.goto(base, wait_until="networkidle")
        cards = page.query_selector_all("#gameCards .card")
        check(len(cards) == 6, f"home cards {len(cards)}")
        if shots:
            page.screenshot(path=str(shots / "home-mobile.png"), full_page=False)

        results = []
        for fn in (play_ladder, play_roulette, play_finger, play_bomb, play_soccer, play_nunchi):
            name = fn.__name__.replace("play_", "")
            bad = overflow(page, name)
            if bad:
                raise AssertionError(bad)
            t = fn(page)
            results.append(t)
            if shots:
                page.wait_for_timeout(900)
                page.evaluate("window.scrollTo(0,0)")
                page.wait_for_timeout(200)
                page.screenshot(path=str(shots / f"{name}-mobile.png"))
        page.click('[data-home]:visible')
        if shots:
            page.click("#helpBtn")
            page.wait_for_timeout(400)
            page.screenshot(path=str(shots / "help-mobile.png"))
            page.click("#helpClose")
            page.wait_for_timeout(300)
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=str(shots / "home-mobile.png"))
        # 관리 페이지
        for path in ("privacy/", "terms/"):
            page.goto(base + path, wait_until="domcontentloaded")
            check("이용약관" in page.title() or "개인정보" in page.title(), f"{path} title")
        # 데스크톱 홈
        d = browser.new_context(viewport={"width": 1280, "height": 900})
        dp = d.new_page()
        watch(dp)
        dp.goto(base, wait_until="networkidle")
        bad = overflow(dp, "desktop-home")
        if bad:
            raise AssertionError(bad)
        if shots:
            dp.screenshot(path=str(shots / "home-desktop.png"), full_page=False)
            dp.click('[data-game="ladder"]')
            dp.click("#ladderStart")
            dp.wait_for_selector("#ladderPlay:not([hidden])")
            dp.click("#ladderRunBtns .big-btn")
            dp.wait_for_function("() => document.querySelectorAll('#ladderResults .result-row').length === 4")
            dp.screenshot(path=str(shots / "ladder-desktop.png"))
        d.close()
        ctx.close()
        browser.close()

    for r in results:
        print("OK", r)
    if httpd:
        httpd.shutdown()
    if ERRORS:
        print("\n".join(ERRORS))
        print("JS ERROR COUNT:", len(ERRORS))
        sys.exit(2)
    print("JS errors: 0, overflow: none")


if __name__ == "__main__":
    main()
