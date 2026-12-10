#!/usr/bin/env python3
"""6개 게임 전 화면 겹침 감사 + 예측/스포일러 방지 점검.

사용: python3 tools/audit_ui.py [--shots DIR] [--dir .]
모바일 390x844 / 데스크톱 1280 두 화면에서 각 게임의 대기·플레이·결과 단계를 모두 캡처하고,
글자/아이콘 텍스트 사각형끼리 겹치는 쌍, 조작 요소(버튼·링크·입력) 사각형끼리 겹치는 쌍을 찾는다.
의도적 오버레이 레이어(.countdown, .finger-result)는 감사에서 제외하고 따로 표기한다.
"""
import argparse
import functools
import json
import sys
import threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent

OVERLAP_JS = r"""
() => {
  const out = { text: [], ctrl: [], dots: [], overlays: [] };
  const overlaySel = '.countdown, .finger-result';
  const dlg = document.querySelector('dialog[open]');
  function visible(el) {
    if (!el || el.closest('[hidden]')) return false;
    // 모달(도움말)이 열려 있으면 뒤 화면은 가려진 것으로 본다
    if (dlg && !dlg.contains(el)) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (parseFloat(cs.opacity || '1') < 0.06) return false;
    // 닫힌 <details> 안쪽처럼 실제로 그려지지 않는 내용은 제외
    if (el.checkVisibility && !el.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) return false;
    return true;
  }
  const items = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const t = (n.nodeValue || '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    const p = n.parentElement;
    if (!p || !visible(p) || p.closest('.skip')) continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    for (const rc of r.getClientRects()) {
      if (rc.width < 2 || rc.height < 2) continue;
      items.push({
        t, tag: p.tagName + (typeof p.className === 'string' && p.className ? '.' + p.className.split(' ')[0] : ''),
        x: rc.left, y: rc.top, w: rc.width, h: rc.height,
        ov: !!p.closest(overlaySel)
      });
    }
  }
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.ov || b.ov) continue;
      if (a.t === b.t && Math.abs(a.x - b.x) < 0.6 && Math.abs(a.y - b.y) < 0.6) continue;
      const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ix > 1.5 && iy > 1.5) {
        out.text.push({ a: a.t.slice(0, 34) + ' [' + a.tag + ']', b: b.t.slice(0, 34) + ' [' + b.tag + ']', area: Math.round(ix * iy * 10) / 10 });
      }
    }
  }
  const ctrls = [].filter.call(document.querySelectorAll('button, a[href], input, select, textarea'), function (el) {
    if (!visible(el) || el.closest(overlaySel)) return false;
    const b = el.getBoundingClientRect();
    return b.width > 2 && b.height > 2;
  });
  for (let i = 0; i < ctrls.length; i++) {
    for (let j = i + 1; j < ctrls.length; j++) {
      const ea = ctrls[i], eb = ctrls[j];
      if (ea.contains(eb) || eb.contains(ea)) continue;
      const a = ea.getBoundingClientRect(), b = eb.getBoundingClientRect();
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 1.5 && iy > 1.5) {
        const name = (el) => (el.id || el.textContent.trim().slice(0, 20) || el.tagName).replace(/\s+/g, ' ');
        out.ctrl.push({ a: name(ea), b: name(eb), area: Math.round(ix * iy * 10) / 10 });
      }
    }
  }
  // 글자가 없는 표식(손가락 원)끼리도 겹치지 않아야 한다
  const dots = [].filter.call(document.querySelectorAll('.finger-dot'), visible);
  for (let i = 0; i < dots.length; i++) {
    for (let j = i + 1; j < dots.length; j++) {
      const a = dots[i].getBoundingClientRect(), b = dots[j].getBoundingClientRect();
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 1.5 && iy > 1.5) out.dots.push({ a: 'finger-dot#' + i, b: 'finger-dot#' + j, area: Math.round(ix * iy * 10) / 10 });
    }
  }
  document.querySelectorAll(overlaySel).forEach(function (el) {
    if (visible(el)) out.overlays.push(el.className.split(' ')[0] + ':' + el.textContent.trim().replace(/\s+/g, ' ').slice(0, 20));
  });
  return out;
}
"""


def serve(d):
    h = functools.partial(SimpleHTTPRequestHandler, directory=str(d))
    s = ThreadingHTTPServer(("127.0.0.1", 0), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_address[1]}/"


class Audit:
    def __init__(self, page, shots, tag):
        self.page = page
        self.shots = shots
        self.tag = tag
        self.rows = []
        self.fails = 0

    def snap(self, label, full=True):
        self.page.wait_for_timeout(320)
        name = f"{self.tag}-{label}".replace("/", "_").replace(" ", "")
        if self.shots:
            self.page.screenshot(path=str(self.shots / f"{name}.png"), full_page=full)
        res = self.page.evaluate(OVERLAP_JS)
        bad = len(res["text"]) + len(res["ctrl"]) + len(res.get("dots", []))
        self.fails += bad
        self.rows.append({"state": f"{self.tag} {label}", "text": res["text"], "ctrl": res["ctrl"],
                          "dots": res.get("dots", []), "overlays": res["overlays"]})
        mark = "OK " if bad == 0 else "!! "
        print(f"{mark}{self.tag:8s} {label:22s} text-overlap={len(res['text'])} ctrl-overlap={len(res['ctrl'])} dot-overlap={len(res.get('dots', []))}"
              + (f" overlay={res['overlays']}" if res["overlays"] else ""))
        for p in res["text"][:6]:
            print("      text:", p)
        for p in res["ctrl"][:6]:
            print("      ctrl:", p)
        for p in res.get("dots", [])[:6]:
            print("      dot:", p)
        return res


def audit_mobile(p, shots, tag, results, base):
    a = Audit(p, shots, tag)
    results.append(a)
    p.goto(base, wait_until="networkidle")
    a.snap("01-home")
    p.click("#helpBtn")
    a.snap("02-help")
    p.click("#helpClose")

    # ── 사다리 ──
    p.click('[data-game="ladder"]')
    a.snap("10-ladder-setup")
    p.click("#ladderStart")
    p.wait_for_selector("#ladderPlay:not([hidden])")
    res = a.snap("11-ladder-play")
    raw = p.evaluate("""() => ({
        boxes: [...document.querySelectorAll('#ladderSvg .ladder-box-txt')].map(t => t.textContent),
        resultsHidden: document.getElementById('ladderResults').hidden,
        info: document.getElementById('ladderInfo').textContent
    })""")
    ok = all(b == "?" for b in raw["boxes"]) and raw["resultsHidden"] and "계산" not in raw["info"]
    print(f"   [ladder] 출발 전 결과 숨김: boxes={set(raw['boxes'])} resultsHidden={raw['resultsHidden']} -> {'OK' if ok else 'FAIL'}")
    p.click("#ladderRunBtns .big-btn")
    p.wait_for_timeout(1200)
    a.snap("12-ladder-mid")
    p.wait_for_function("() => document.querySelectorAll('#ladderResults .result-row').length >= 4", timeout=20000)
    a.snap("13-ladder-result")
    p.click('[data-home]:visible')

    # ── 룰렛 ──
    p.click('[data-game="roulette"]')
    a.snap("20-roulette-setup")
    p.click("#rouletteStart")
    p.wait_for_selector("#roulettePlay:not([hidden])")
    a.snap("21-roulette-play")
    p.click("#rouletteSpin")
    p.wait_for_timeout(900)
    mid = p.inner_text("#rouletteResult")
    a.snap("22-roulette-spin")
    print(f"   [roulette] 회전 중 결과 문구: {mid!r} -> {'OK' if '당첨' not in mid else 'FAIL'}")
    p.wait_for_selector("#rouletteResult.win", timeout=15000)
    a.snap("23-roulette-result")
    p.click('[data-home]:visible')

    # ── 손가락 ──
    p.click('[data-game="finger"]')
    a.snap("30-finger-empty")
    for _ in range(3):
        p.click("#fingerAdd")
        p.wait_for_timeout(120)
    a.snap("31-finger-3")
    p.wait_for_selector("#fingerResult:not([hidden])", timeout=10000)
    a.snap("32-finger-result")
    p.click("#fingerClear")
    p.click('[data-home]:visible')

    # ── 폭탄 ──
    p.click('[data-game="bomb"]')
    a.snap("40-bomb-setup")
    p.click("#bombStart")
    p.wait_for_selector("#bombPlay:not([hidden])")
    a.snap("41-bomb-play")
    for _ in range(12):
        if p.is_visible("#bombResult"):
            break
        btn = p.query_selector("#bombGrid .bomb-cell:not(.safe):not(.boom):not(.taken)")
        if not btn:
            break
        btn.click()
        p.wait_for_timeout(80)
    p.wait_for_selector("#bombResult:not([hidden])")
    a.snap("42-bomb-result")
    p.click('[data-home]:visible')

    # ── 승부차기 ──
    p.click('[data-game="soccer"]')
    a.snap("50-soccer-setup")
    p.fill("#soccerKicker", "민수")
    p.fill("#soccerKeeper", "지훈")
    p.click("#soccerStart")
    p.wait_for_selector("#soccerCurtain:not([hidden])")
    a.snap("51-soccer-curtain")
    p.click("#soccerCurtainBtn")
    a.snap("52-soccer-kickpick")
    p.click('#soccerDirs button[data-dir="left"]')
    a.snap("53-soccer-kickpicked")
    p.click("#soccerPass")
    p.wait_for_selector("#soccerCurtain:not([hidden])")
    a.snap("54-soccer-keepercurtain")
    p.click("#soccerCurtainBtn")
    a.snap("55-soccer-keeperpick")
    p.click('#soccerDirs button[data-dir="left"]')
    p.wait_for_selector("#soccerReveal:not([hidden])")
    a.snap("56-soccer-reveal")
    leak = p.evaluate("() => ({sel: document.querySelectorAll('#soccerDirs button.sel').length, ball: document.getElementById('soccerBall').className, keeper: document.getElementById('soccerKeeperFig').className, pickShown: !document.getElementById('soccerPick').hidden})")
    print(f"   [soccer] 골키퍼 선택 직후 노출: {leak} -> {'OK' if (leak['sel']==0 and leak['ball']=='ball' and leak['keeper']=='keeper' and not leak['pickShown']) else 'FAIL'}")
    p.click("#soccerRevealBtn")
    p.wait_for_timeout(1200)
    a.snap("57-soccer-count")
    cd = p.evaluate("() => ({ball: document.getElementById('soccerBall').className, keeper: document.getElementById('soccerKeeperFig').className, num: document.getElementById('soccerCountNum').textContent})")
    print(f"   [soccer] 카운트다운 중 방향 숨김: {cd} -> {'OK' if cd['ball']=='ball' and cd['keeper']=='keeper' else 'FAIL'}")
    p.wait_for_selector("#soccerResult:not([hidden])", timeout=8000)
    a.snap("58-soccer-result-save")
    p.click("#soccerAgain")
    p.wait_for_selector("#soccerCurtain:not([hidden])")
    p.click("#soccerCurtainBtn")
    p.click('#soccerDirs button[data-dir="right"]')
    p.click("#soccerPass")
    p.click("#soccerCurtainBtn")
    p.click('#soccerDirs button[data-dir="center"]')
    p.click("#soccerRevealBtn")
    p.wait_for_selector("#soccerResult:not([hidden])", timeout=8000)
    a.snap("59-soccer-result-goal")
    p.click('[data-home]:visible')

    # ── 눈치게임 ──
    p.click('[data-game="nunchi"]')
    a.snap("60-nunchi-setup")
    for i in range(4):
        p.fill(f"#nunchiPlayers input >> nth={i}", f"P{i+1}")
    p.click("#nunchiStart")
    p.wait_for_selector("#nunchiCurtain:not([hidden])")
    a.snap("61-nunchi-curtain")
    p.click("#nunchiCurtainBtn")
    a.snap("62-nunchi-pad")
    p.click("#nunchiNums button >> nth=1")
    p.wait_for_selector("#nunchiCurtain:not([hidden])")
    a.snap("63-nunchi-handoff")
    hand = p.evaluate("""() => ({text: document.getElementById('nunchiPlay').innerText, padHidden: document.getElementById('nunchiPad').hidden})""")
    print(f"   [nunchi] 선택 직후 가림 화면: padHidden={hand['padHidden']} text={hand['text']!r}")
    p.click("#nunchiCurtainBtn")
    # 나머지 참가자
    for idx in (0, 2, 3):
        p.wait_for_selector("#nunchiCurtain:not([hidden])")
        p.click("#nunchiCurtainBtn")
        p.wait_for_selector("#nunchiPad:not([hidden])")
        p.click(f"#nunchiNums button >> nth={idx}")
        p.wait_for_selector("#nunchiCurtain:not([hidden])")
        p.click("#nunchiCurtainBtn")
    p.wait_for_selector("#nunchiCurtain:not([hidden])")
    a.snap("64-nunchi-wait")
    p.click("#nunchiCurtainBtn")
    p.wait_for_timeout(600)
    a.snap("65-nunchi-countdown")
    p.wait_for_selector("#nunchiResult:not([hidden])", timeout=15000)
    a.snap("66-nunchi-result")
    p.click('[data-home]:visible')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=str(ROOT))
    ap.add_argument("--shots", default="")
    ap.add_argument("--json", default="")
    ap.add_argument("--only", default="")
    ap.add_argument("--base", default="", help="라이브 URL로 감사할 때(예: https://naegi-games.pages.dev/)")
    args = ap.parse_args()
    shots = Path(args.shots) if args.shots else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)

    httpd = None
    if args.base:
        base = args.base
    else:
        httpd, base = serve(args.dir)
    results = []
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            for tag, vp, mob in (("mobile", {"width": 390, "height": 844}, True),
                                 ("desktop", {"width": 1280, "height": 900}, False)):
                if args.only and args.only != tag:
                    continue
                ctx = b.new_context(viewport=vp, device_scale_factor=2, is_mobile=mob, has_touch=mob)
                p = ctx.new_page()
                errs = []
                p.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
                p.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)
                audit_mobile(p, shots, tag, results, base)
                if errs:
                    print(f"!! {tag} JS errors:", errs)
                ctx.close()
            b.close()
    finally:
        if httpd:
            httpd.shutdown()

    total = sum(len(r["text"]) + len(r["ctrl"]) + len(r.get("dots", [])) for a in results for r in a.rows)
    print("\n=== 겹침 총계:", total, "건 / 상태", sum(len(a.rows) for a in results), "개 ===")
    if args.json:
        Path(args.json).write_text(json.dumps([{"tag": a.tag, "rows": a.rows} for a in results], ensure_ascii=False, indent=1), encoding="utf-8")
    sys.exit(0 if total == 0 else 3)


if __name__ == "__main__":
    main()
