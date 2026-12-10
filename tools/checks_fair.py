#!/usr/bin/env python3
"""공정성·예측 방지 점검: 룰렛·폭탄·손가락이 균등 랜덤인지, 결과가 미리 보이지 않는지.

사용: python3 tools/checks_fair.py [--dir .] [--spins 20] [--bombs 40] [--fingers 12]
"""
import argparse
import collections
import functools
import math
import threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent


def serve(d):
    h = functools.partial(SimpleHTTPRequestHandler, directory=str(d))
    s = ThreadingHTTPServer(("127.0.0.1", 0), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_address[1]}/"


def chi2_p(obs, expected_each):
    chi = sum((o - expected_each) ** 2 / expected_each for o in obs)
    df = len(obs) - 1
    # Wilson–Hilferty 근사로 p값
    if df <= 0:
        return 1.0
    z = ((chi / df) ** (1 / 3) - (1 - 2 / (9 * df))) / math.sqrt(2 / (9 * df))
    return 0.5 * math.erfc(z / math.sqrt(2))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=str(ROOT))
    ap.add_argument("--spins", type=int, default=20)
    ap.add_argument("--bombs", type=int, default=40)
    ap.add_argument("--fingers", type=int, default=12)
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    httpd, base = serve(args.dir)

    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
            p = ctx.new_page()
            errs = []
            p.on("pageerror", lambda e: errs.append(str(e)))

            # ── 룰렛: 4명 고정, 스핀 결과와 바늘 아래 칸이 일치하는지 + 당첨 분포 ──
            p.goto(base, wait_until="networkidle")
            p.click('[data-game="roulette"]')
            for i in range(4):
                p.fill(f"#roulettePlayers input >> nth={i}", f"R{i+1}")
            p.click("#rouletteStart")
            wins = collections.Counter()
            order = ["R1", "R2", "R3", "R4"]
            mismatch = 0
            turns = []
            for k in range(args.spins):
                p.click("#rouletteSpin")
                p.wait_for_selector("#rouletteResult.win", timeout=15000)
                name = p.inner_text("#rouletteResult b")
                # 바늘(위쪽) 아래에 있는 조각이 발표된 당첨자와 같은지
                under = p.evaluate("""() => {
                    const svg = document.getElementById('rouletteSvg');
                    const r = svg.getBoundingClientRect();
                    const x = r.left + r.width * 0.5;
                    const y = r.top + r.height * (38 / 300);   // 바늘 끝 바로 아래 = 조각 영역
                    const g = document.getElementById('wheelSectors');
                    const paths = [...g.querySelectorAll('path')];
                    for (const el of document.elementsFromPoint(x, y)) {
                        if (el.tagName && el.tagName.toLowerCase() === 'path' && paths.includes(el)) {
                            const idx = paths.indexOf(el);
                            const txt = g.querySelectorAll('text')[idx];
                            return txt ? txt.textContent.replace('…', '') : null;
                        }
                    }
                    return null;
                }""")
                if under is None or not name.startswith(under):
                    mismatch += 1
                wins[name] += 1
                turns.append(round(p.evaluate("""() => {
                    const t = document.getElementById('wheelRotate').getAttribute('transform');
                    return parseFloat(t.replace(/[^0-9.\\-]/g, ''));
                }"""), 1))
                p.click("#rouletteAgain")
            print("룰렛: 당첨 분포", dict(wins))
            print("룰렛: 바늘-발표 불일치", mismatch, "/", args.spins)
            print("룰렛: 매 스핀 최종 회전각", turns, "(직전 대비 1800° 이상 회전)")
            p.click('[data-home]:visible')

            # ── 폭탄: 폭탄 칸 분포 ──
            p.click('[data-game="bomb"]')
            p.click("#bombStart")
            slots = collections.Counter()
            for k in range(args.bombs):
                for _ in range(16):
                    if p.is_visible("#bombResult"):
                        break
                    btn = p.query_selector("#bombGrid .bomb-cell:not(.safe):not(.boom):not(.taken)")
                    if not btn:
                        break
                    btn.click()
                    p.wait_for_timeout(30)
                p.wait_for_selector("#bombResult:not([hidden])")
                boom = p.query_selector("#bombGrid .bomb-cell.boom")
                slots[int(boom.get_attribute("data-i"))] += 1
                p.click("#bombAgain")
            print("폭탄: 칸별 폭탄 분포", dict(sorted(slots.items())), "/(8칸)", args.bombs, "판")
            p.click('[data-home]:visible')

            # ── 손가락: 가상 손가락 3개, 당첨 손가락 분포 ──
            p.click('[data-game="finger"]')
            fingers = collections.Counter()
            for k in range(args.fingers):
                for _ in range(3):
                    p.click("#fingerAdd")
                    p.wait_for_timeout(90)
                before = p.evaluate("() => !!document.querySelector('.finger-dot.bang')")
                p.wait_for_selector("#fingerResult:not([hidden])", timeout=12000)
                idx = p.evaluate("""() => {
                    const dots = [...document.querySelectorAll('#fingerLayer .finger-dot')];
                    return dots.findIndex(d => d.classList.contains('bang'));
                }""")
                fingers[idx] += 1
                if before:
                    print("  !! 카운트다운 전에 당첨 표시됨")
                p.click("#fingerClear")
            print("손가락: 당첨 손가락 분포(0=1번째)", dict(sorted(fingers.items())), "/", args.fingers, "판")
            p.click('[data-home]:visible')

            if errs:
                print("JS errors:", errs)

            # 균등성(카이제곱) 요약
            for label, counter, n_slots, n in (("룰렛", wins, 4, args.spins),
                                               ("폭탄", slots, 8, args.bombs),
                                               ("손가락", fingers, 3, args.fingers)):
                if label == "룰렛":
                    obs = [counter.get(order[i], 0) for i in range(n_slots)]
                else:
                    obs = [counter.get(i, 0) for i in range(n_slots)]
                exp = n / n_slots
                pv = chi2_p(obs, exp)
                print(f"{label}: 관측 {obs} 기대 {exp:.1f} 카이제곱 p={pv:.3f} -> {'균등과 모순 없음' if pv > 0.001 else '편향 의심'}")
            b.close()
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
