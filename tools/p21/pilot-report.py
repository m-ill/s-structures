"""Build a Korean software test record from the four original browser sessions.

Usage: python tools/p21/pilot-report.py <pilot-directory> <evidence-directory> <new-output.pdf> [--ci <zip-directory>] [--compact]
Requires Python 3.11+, ReportLab with Pillow, Node.js, Git, the original PNGs and six GitHub validation ZIPs.
By default the ZIPs are read from tmp/p21/gh-<workflow-run-id>.
"""
from argparse import ArgumentParser
from datetime import datetime, timedelta, timezone
from hashlib import file_digest, sha256
from pathlib import Path
import json
import re
import subprocess
import zlib
from zipfile import ZipFile

from reportlab import rl_config
from reportlab.pdfbase.pdfdoc import PDFImageXObject
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

W, H = A4
L, R = 41, W - 41
A = R - L
INK, NAVY, MUTED = '#102942', '#0D3656', '#465F75'
TEAL, BLUE, GOLD = '#006C65', '#174F90', '#8C5200'
LINE, ICE, MINT, CREAM = '#CDDDE3', '#F1F6F9', '#E4F5F1', '#FFF3DA'
WHITE = '#FFFFFF'
FONT = 'SStructuresSans'
pdfmetrics.registerFont(TTFont(FONT, 'assets/fonts/phase24/SStructuresSans.ttf'))


def read(path):
    return json.loads(path.read_bytes())


def check(predicate, label):
    if not predicate:
        raise ValueError(label)


def digest(path):
    # The original report files can be tens of megabytes each.
    with path.open('rb') as stream:
        return file_digest(stream, 'sha256').hexdigest()


def validate_ci(evidence, candidate, tree, ci_dir, runtime):
    inventory = evidence / 'ci-artifacts.json'
    ci = read(inventory)
    check(ci['commit'] == candidate and ci['status'] == 'success', 'Wrong CI')
    match = re.fullmatch(r'https://github\.com/m-ill/s-structures/actions/runs/([0-9]+)', ci['workflow'])
    check(match, 'Invalid validation workflow URL')
    folder = ci_dir or Path('tmp/p21') / ('gh-' + match[1])
    # Only the original, byte-pinned 009687df inventory predates --list.
    # Its signed-off ZIP hashes fix the old list. Require both OS lists to match.
    archived = digest(inventory) == '3650240ab182c816a64e22fc51213217ef38433dc5f5fe3738af142a334805fe'
    manifests = {
        'phase19': 'verification/specs/phase19/m5-m10-tests.json',
        'phase21': 'verification/specs/phase21/tests.json',
    }
    specs = {step: read(Path(path)) for step, path in manifests.items()}
    tests = {
        'validation': None if archived else json.loads(subprocess.check_output(
            ['node', 'tools/run-public-validation.mjs', '--list'])),
        **{step: spec['tests'] for step, spec in specs.items()},
    }
    rows = []
    for system, platform in [('Windows', 'win32'), ('Ubuntu', 'linux')]:
        row = [system]
        for step, expected in tests.items():
            name = f'{step}-{system.lower()}-latest'
            entry = ci['artifacts'][name]
            path = folder / (name + '.zip')
            check(0 < path.stat().st_size == entry['bytes'] <= 1024**2
                  and digest(path) == entry['sha256'], 'Wrong ZIP ' + name)
            with ZipFile(path) as archive:
                check(len(archive.namelist()) == len(set(archive.namelist()))
                      and sum(item.file_size for item in archive.infolist()) <= 8 * 1024**2,
                      'Unexpected archive size or duplicate entry in ' + name)
                raw = archive.read('validation.json')
                report = json.loads(raw)
                env = report['runtime']
                check(report['source'] == {'commit': candidate, 'tree': tree, 'trackedChanges': ''}
                      and env['platform'] == platform and env['arch'] == 'x64' and env['node'] == runtime,
                      'Wrong source or runtime ' + name)
                names = [result['test'] for result in report['results']]
                if archived and step == 'validation' and expected is None:
                    tests[step] = expected = names
                check(names and names == expected and len(names) == len(set(names)),
                      'Wrong tests or order ' + name)
                check(report['passed'] == entry['passed'] == len(names)
                      and report['failed'] == entry['failed'] == 0, 'Regression failure ' + name)
                if step in specs:
                    spec = json.dumps(specs[step], ensure_ascii=False, separators=(',', ':')).encode()
                    check(report['manifestPath'] == manifests[step] and report['manifestHash'] == sha256(spec).hexdigest()
                          and report['planned'] == report['executed'] == len(names), 'Wrong manifest ' + name)
                for i, result in enumerate(report['results'], 1):
                    log = f"{i:02}-{Path(result['test']).name}.log"
                    check(result['status'] == 'PASS' and result['exitCode'] == 0 and result['log'] == log
                          and result.get('signal') is None
                          and sha256(archive.read(log)).hexdigest() == result['sha256'], 'Invalid result ' + log)
                if step == 'phase21':
                    check(raw == (evidence / f'validation-{system.lower()}.json').read_bytes(),
                          'Different archived Phase 21 report ' + name)
                row.append(f"{report['passed']} / {len(expected)}")
        rows.append(row)
    return ci, rows


def validate(pilot, evidence, ci_dir):
    summary = read(pilot / 'summary.json')
    can = summary['candidate']
    check(re.fullmatch('[a-f0-9]{40}', can), 'Invalid candidate commit')
    paths = ['src', 'server', 'index.html', 'package.json', 'assets']
    tree, *oids = subprocess.check_output(['git', 'rev-parse', can + '^{tree}',
                                           *(can + ':' + p for p in paths)], text=True).splitlines()
    objects = dict(zip(paths, oids, strict=True))
    assets = objects.pop('assets')
    check(summary['verifiedGitObjects'] == objects, 'Browser source differs from candidate')
    runtime = summary['environments'][0]['node']
    ci, ci_rows = validate_ci(evidence, can, tree, ci_dir, runtime)
    check(summary['inputKind'] == 'p21-browser-reconstruction-v1'
          and digest(pilot / 'input-book.json') == summary['inputFileSha256'], 'Wrong pilot input')
    check(summary['counts'] == dict(sessions=4, completed=4, captures=76), 'Incomplete pilot')
    check(summary['fullNativeChunks'] and not summary['blockers'], 'Native reports not verified')
    captures = {}
    for name in ('chrome-ui', 'chrome-native', 'msedge-ui', 'msedge-native'):
        path = pilot / name / 'capture-manifest.json'
        item = summary['digests'][name]
        check(digest(path) == item['digests']['captures'], 'Unverified capture list')
        entries = read(path)['entries']
        check(len(entries) == 19, 'Expected 19 steps')
        for record in entries:
            image = path.parent / record['screenshotPath']
            check(image.parent == path.parent and digest(image) == record['sha256'], 'Invalid screenshot')
            check(record['inputHash'] == summary['inputHash'], 'Input changed')
            captures[name, record['stepId']] = (image, record)
        for fmt in ('html', 'json', 'csv'):
            check(digest(path.parent / ('original-report.' + fmt)) == item['digests'][fmt], fmt)
    browsers = []
    for platform in ('chrome', 'edge'):
        data = read(evidence / ('medium-' + platform + '.json'))
        check(data['candidate'] == can and data['verifiedGitObjects'] == objects and data['ok'], 'M test incomplete')
        check(data['metrics']['measuredCycles'] == 30 and data['environment']['node'] == runtime, 'M sample or runtime')
        browsers.append(data)
    check(browsers[0]['metrics']['warmupCycles'] == browsers[1]['metrics']['warmupCycles']
          and len(browsers[0]['cancellations']) == len(browsers[1]['cancellations']) == 3, 'Different M trials')
    node = [read(evidence / ('medium-node' + suffix + '.json')) for suffix in ('', '-repeat2', '-repeat3')]
    check(all(d['candidate'] == can and d['verifiedGitObjects'] == objects and d['qualified']
              for d in node), 'Node test incomplete')
    defaults = []
    for suffix in ('', '-repeat2', '-repeat3'):
        default = read(evidence / ('medium-node-default' + suffix + '.json'))
        check(default['candidate'] == can and default['verifiedGitObjects'] == objects
              and default['qualified'] and not default['environment']['flags'],
              'Default Node test incomplete')
        defaults.append(default)
    check(all('v' + d['environment']['node'] == runtime for d in node + defaults)
          and len({d['fixtureSha256'] for d in browsers + node + defaults}) == 1,
          'Different Node runtime or M fixture')
    native = read(evidence / 'native-iab.json')
    proj = read(pilot / 'projection.json')
    check(read(evidence / 'pilot-summary.json') == summary and read(evidence / 'projection.json') == proj,
          'Pilot and release evidence differ')
    # Reuse the release gate's checks, including the single archived in-app
    # revision exception. New evidence must bind all sessions to one commit.
    subprocess.run(['node', '--input-type=module', '-', str(evidence), assets], check=True, text=True, input="""
        import { readFileSync } from 'node:fs';
        import { join } from 'node:path';
        import { verifyPilot } from './tools/p21/verify-browser-evidence.mjs';
        import { verifyInternalBrowser } from './tools/p21/release-evidence.mjs';
        const read = name => JSON.parse(readFileSync(join(process.argv[2], name + '.json')));
        const pilot = read('pilot-summary'), projection = read('projection');
        verifyPilot(pilot, projection, { chrome: read('medium-chrome'), msedge: read('medium-edge') });
        verifyInternalBrowser(read('native-iab'), pilot, projection, process.argv[3]);
    """)
    review, pdf = proj['review']['summary'], proj['review']['capability']['pdf']
    check(review['checkCount'] == sum(review['counts'].values()), 'Inconsistent review totals')
    check(pdf['minimumPages'] > pdf['maxPages'], 'Unexpected PDF limit')
    for item in summary['digests'].values():
        check(item['counts']['analyses'] == len(proj['rows'])
              and item['counts']['reviewChecks'] == review['checkCount']
              and item['productPdf']['status'] == 'blocked' and item['productPdf']['code'] == pdf['code'],
              'Session counts or PDF result differ')
    return summary, captures, ci, ci_rows, browsers, node, defaults, native, proj


class Pages:
    def __init__(self, path, commit, captured, compact=False):
        self.parts = 4 if compact else 1
        self.frames = set()
        self.capture_keys = set()
        self.doc = Canvas(str(path), pagesize=A4, invariant=1, pageCompression=1)
        self.doc.setTitle('S-Structures | Phase 21 개발판 검증 기록')
        self.doc.setAuthor('S-Structures')
        self.commit = commit
        self.captured = captured
        last = max(datetime.fromisoformat(record['timestamp']) for _, record in captured.values())
        self.capture_date = last.astimezone(timezone(timedelta(hours=9))).strftime('%Y.%m.%d')
        self.number = 0

    def box(self, x, y, w, h, color):
        self.doc.setFillColor(HexColor(color))
        self.doc.rect(x, H-y-h, w, h, stroke=0, fill=1)

    def rule(self, y):
        self.box(L, y, A, .7, LINE)

    def text(self, x, y, value, size=10.6, color=INK, bold=False, align='left', limit=None, font=FONT):
        value = str(value)
        d = self.doc
        if font == FONT:
            glyphs = pdfmetrics.getFont(font).face.charToGlyph
            check(all(glyphs.get(ord(c)) for c in value), 'Missing glyph in ' + value)
        width = pdfmetrics.stringWidth(value, font, size)
        if limit:
            check(width <= limit, f'Overlong label {value} ({width:.1f} > {limit})')
        if align == 'right':
            x -= width
        check(L - 1 <= x and x + width <= R + 1 and 8 <= y <= H-10, 'Outside page ' + value)
        d.saveState()
        d.setFillColor(HexColor(color))
        d.setStrokeColor(HexColor(color))
        d.setLineWidth(.023 * size)
        t = d.beginText(x, H-y)
        t.setFont(font, size)
        if bold:
            t.setTextRenderMode(2)
        t.textOut(value)
        d.drawText(t)
        d.restoreState()

    def start(self, label, title, subtitle):
        if self.number:
            self.doc.showPage()
        self.number += 1
        self.box(0, 0, W, 6, TEAL)
        self.text(L, 39, 'S-STRUCTURES', 11.6, NAVY, font='Helvetica-Bold')
        self.text(L + 107, 39, 'PHASE 21    /    ' + label, 9.2, TEAL, font='Helvetica-Bold')
        self.text(R, 39, '개발판 소프트웨어 검증', 9.1, MUTED, align='right')
        self.rule(52)
        self.text(L, 92, title, 23, INK, True)
        self.text(L, 119, subtitle, 11, MUTED)
        self.rule(784)
        self.text(L, 805, f'{self.capture_date} KST     /     {self.commit[:12]}     /     CPU  f64',
                  8.7, MUTED, font='Helvetica')
        self.text(R - 64, 805, '구조설계 자격 미확립', 8.8, MUTED, align='right')
        self.text(R, 805, f'{self.number:02}   /   07', 9.5, TEAL, align='right', font='Helvetica-Bold')

    def section(self, y, title):
        self.box(L, y-11, 3, 13, TEAL)
        self.text(L+11, y, title, 12.4, NAVY, True)

    def lines(self, y, values, size=10.4, color=INK):
        for i, line in enumerate(values):
            self.text(L, y + 17*i, line, size, color)

    def callout(self, y, title, values, warning=False):
        self.box(L, y, A, 44 + 17*len(values), CREAM if warning else MINT)
        self.text(L+14, y+22, title, 11, GOLD if warning else TEAL, True)
        for i, line in enumerate(values):
            self.text(L+14, y+42+17*i, line, 10.0, INK, limit=A-28)

    def table(self, y, widths, rows, right=(), height=29, size=10.2):
        widths = [*widths, A-sum(widths)]
        for i, row in enumerate(rows):
            x = L
            check(len(widths) == len(row), 'Column count')
            if not i or i % 2:
                self.box(L, y, A, height, NAVY if not i else ICE)
            for j, (value, width) in enumerate(zip(row, widths)):
                pos = x+width-10 if j in right else x+10
                self.text(pos, y+(height+size*.7)/2, value, size, WHITE if not i else INK,
                          not i, 'right' if j in right else 'left', width-18)
                x += width
            y += height
        self.rule(y)

    def screen(self, session, step, label):
        path, row = self.captured[session, step]
        self.frames.add((session, step))
        h = A * 960 / 1536
        self.box(L-1, 141, A+2, h+2, LINE)
        # Binary Flate is lossless. Avoid a second ASCII85 envelope around
        # the four full-size captures in the lightweight evidence download.
        previous = rl_config.useA85
        try:
            rl_config.useA85 = False
            # Shorter rows let the 32 KiB DEFLATE window find repeated UI
            # details further up the screen. Partition only the stored RGB
            # stream. The four pages still show the complete 1536 x 960 frame.
            from PIL import Image
            from reportlab.lib.utils import ImageReader
            with Image.open(path) as original:
                check(original.size == (1536, 960) and original.mode == 'RGB', 'Expected RGB capture')
                width = original.width // self.parts
                for i in range(self.parts):
                    band = original.crop((i * width, 0, (i + 1) * width, original.height))
                    self.capture_keys.add(sha256(band.tobytes()).digest())
                    self.doc.drawImage(ImageReader(band), L + A * i / self.parts,
                                       H - 142 - h, A / self.parts, h)
        finally:
            rl_config.useA85 = previous
        self.text(L, 481, label, 9.2, MUTED)
        self.text(R, 481, 'SHA-256   ' + row['sha256'][:12], 8.4, MUTED, align='right', font='Courier')


def compact_captures(pages, compact=False):
    """Repack full-resolution RGB data, without changing a pixel or page."""
    images = [obj for obj in pages.doc._doc.idToObject.values() if isinstance(obj, PDFImageXObject)]
    check(len(pages.frames) == 4, 'Capture count')
    check(len(images) == len(pages.capture_keys) > 0, 'Capture stream count')
    remaining = pages.capture_keys.copy()
    width = 1536 // pages.parts
    if compact:
        # Optional build-time optimization. Readers still need only FlateDecode.
        import zopfli.zlib
    for obj in images:
        check((obj.width, obj.height) == (width, 960) and tuple(obj._filters) == ('FlateDecode',),
              'Unexpected capture encoding')
        pixels = zlib.decompress(obj.streamContent)
        check(len(pixels) == width * 960 * 3, 'Expected full RGB capture')
        key = sha256(pixels).digest()
        check(key in remaining, 'Unexpected capture pixels')
        remaining.remove(key)
        packed = zopfli.zlib.compress(pixels, numiterations=5) if compact else zlib.compress(pixels, 9)
        check(zlib.decompress(packed) == pixels, 'Capture pixel change')
        obj.streamContent = packed
    check(not remaining, 'Missing capture pixels')


def build(pilot, evidence, output, ci_dir=None, *, compact=False):
    check(not output.exists(), 'Use a new output path')
    summary, captures, ci, ci_rows, browsers, node, defaults, native, proj = validate(pilot, evidence, ci_dir)
    p = Pages(output, summary['candidate'], captures, compact)
    cases = {r['caseId']: r for r in proj['rows']}
    sessions = summary['counts']
    review, pdf = proj['review']['summary'], proj['review']['capability']['pdf']
    counts = review['counts']
    direct = sum(r['method'] == 'direct' for r in cases.values())
    model = read(pilot / 'input-book.json')['pages'][0]['model']
    actual = {k: len(model[k]) for k in ('nodes', 'members', 'loads')}
    check(actual == native['model'], 'Different in-app model')
    fixed = sum(n.get('support') == 'fixed' for n in model['nodes'])
    rigid = sum(d['type'] == 'rigid' for d in model['diaphragms'])
    floor_z = sorted({n['z'] for n in model['nodes']})
    heights = ' / '.join(f'{b-a:.1f}' for a, b in zip(floor_z, floor_z[1:]))
    columns = sum(m['id'].startswith('C') for m in model['members'])
    beams = actual['members'] - columns
    combinations = len(model['loadCombinations'])
    check(combinations == native['designSources'] and not model['analysisSettings']['includeSelfWeight'],
          'Unexpected source count or automatic self-weight')

    def displacement(case):
        return f"{cases['A-'+case]['dmax'] * 1000:.6f}"

    p.start('OVERVIEW', f'{len(floor_z)-1}층 골조의 해석과 복원 검증',
            '동일한 입력을 Chrome과 Edge에서 두 가지 경로로 실행하고 결과와 저장 기록을 대조했다.')
    p.box(L, 149, A, 104, NAVY)
    for i, (value, caption) in enumerate([
        (f"{sessions['completed']} / {sessions['sessions']}", '완료한 브라우저 세션'),
        (str(len(cases)), '세션당 해석 기록'), (f"{review['checkCount']:,}", '세션당 예비검토 항목'),
    ]):
        x = L+19+i*A/3
        if i:
            p.box(x-19, 167, .7, 68, '#52708B')
        p.text(x, 196, value, 28, WHITE, font='Helvetica-Bold')
        p.text(x, 227, caption, 10.8, '#D8E8F0')
    p.section(292, '어디까지 확인했나')
    p.table(311, [118, 78], [
        ('검증 대상', '결과', '근거'),
        ('수치와 상태', '일치', f'1차 {len(cases)-direct}건과 Direct {direct}건의 물리 결과 및 검토 상태'),
        ('저장과 복원', '일치', '페이지를 다시 연 후 결과 기록과 보고서 해시 대조'),
        ('원본 파일', '완료', f"HTML, JSON, CSV 각 {sessions['completed']}개 및 세션별 행 대조"),
        ('자동 PDF', '제한', f"예상 최소 {pdf['minimumPages']:,}쪽이 제품 한도 {pdf['maxPages']:,}쪽을 초과"),
        ('최종 설계 전달', '차단', f"검토를 마치지 못한 항목 {counts['NOT_CHECKED']:,}건"),
    ], height=31)
    p.section(542, '실행 환경과 비교 기준')
    for i, env in enumerate(r for r in summary['environments'] if r['route'] == 'ui'):
        label = 'Chrome' if env['channel'] == 'chrome' else 'Edge'
        display = env['viewport']
        check(env['os'] == 'win32', 'Unexpected pilot OS')
        p.text(L, 570+i*20, label + ' ' + env['version'], 10.6, BLUE, True)
        p.text(L+172, 570+i*20, f"Windows {env['release']} {env['arch']}   /   "
               f"{display['width']} x {display['height']}   /   UI 및 WebMCP", 10.4)
    p.lines(619, ['화면 조작과 브라우저의 WebMCP 호출을 각각 독립 세션에서 실행했다. 물리 결과와 검토 상태를',
                  '같은 형식으로 변환해 비교하고, 실행 시각이 포함된 원본 파일은 해당 세션 안에서 검증했다.'])
    p.callout(673, '이 기록의 적용 범위',
              ['공개 기록에서 복원한 합성 모델의 소프트웨어 시험이다. 실제 대지와 기존 입력의 일치,',
               '구조안전과 설계 적합성, 외부 해석기 비교 및 독립 검토는 확립되지 않았다.'], True)

    p.start('MODEL', '입력 조건과 복원 범위',
            '이전 시험 기록을 토대로 층별 하중 산정 면적을 36 m²로 가정했다. 모든 세션이 같은 파일을 읽었다.')
    p.screen('chrome-ui', 'import', '화면 01   /   Chrome UI   /   복원 입력을 불러온 직후의 모델')
    p.section(516, '시험 모델의 가정')
    p.table(532, [108], [
        ('구분', '모델에 적용한 값'),
        ('기하와 구속', f"층고 {heights} m, 절점 {actual['nodes']}개, 고정 지점 {fixed}개, 강체 다이어프램 {rigid}개"),
        ('부재와 하중', f"RC 기둥 {columns}개, 보 {beams}개, 하중 {actual['loads']}개, 조합 {combinations}개, 자중은 한 번만 반영"),
        ('하중 조건', '층과 지붕 고정하중 8 / 6 kPa, 풍압 1 kPa, 시험용 지진계수 0.15'),
    ], height=28)
    p.lines(672, ['대지 정보는 이전 PILOT_RETEST_REPORT.md의 기록을 참고했다. 실제 경계, 기존 건물 면적,',
                  '지반과 재료, 배근, 적용 하중은 별도 확인이 필요하다. 옛 Book 원본은 확보하지 못했다.'])
    p.text(L, 729, '복원 입력 파일의 SHA-256', 9.5, TEAL, True)
    p.text(L, 749, summary['inputFileSha256'], 9.2, INK, font='Courier')

    p.start('ANALYSIS', '동일 조합으로 비교한 최대변위',
            '저장한 원시 변위의 단위는 m다. 아래 표는 같은 값을 mm로 환산해 소수점 여섯 자리까지 표시했다.')
    p.screen('msedge-native', 'A-DIRECT-X', '화면 12   /   Edge WebMCP   /   MAX-EX-P의 Direct X 결과 선택')
    p.section(516, '조합별 검산')
    p.table(532, [123, 121, 145], [
        ('기준 조합', '1차 변위 (mm)', '비교 대상', '비교 변위 (mm)'),
        ('D-ONLY', displacement('D-ONLY'), '1.4D 선형 배율', displacement('ULS-G1')),
        ('MAX-EX-P', displacement('MAX-EX-P'), 'Direct X', displacement('DIRECT-X')),
        ('MAX-EY-P', displacement('MAX-EY-P'), 'Direct Y', displacement('DIRECT-Y')),
    ], right=(1, 3), height=28)
    amp = captures['msedge-native', 'A-DIRECT-X'][1]['actual']['value']
    p.lines(674, [f'화면의 {amp:.3f}은 절점별 변위 성분의 증폭률 중 최댓값이다. 전체 최대변위의 비율과 구분한다.',
                  f'복원 모델의 음의 Y 방향 조합 MAX-EY-N에서 계산한 최대변위는 {displacement("MAX-EY-N")} mm다.',
                  'Direct Y에는 양의 방향 MAX-EY-P가 사용되므로 그 조합의 1차 결과를 기준으로 삼았다.'])
    p.text(L, 749, '비교 대상에는 부재력, 반력, 절점 변위와 수렴 상태가 포함된다.', 10, TEAL)

    p.start('REVIEW', '예비검토 결과와 출력 한도',
            f'{combinations}개 조합을 한 번씩 검토했다. Direct 결과가 있는 {direct}개 조합에서는 해당 결과를 선택했다.')
    p.screen('chrome-native', 'product-pdf', '화면 17   /   Chrome WebMCP   /   검토 집계와 자동 PDF 제한 안내')
    p.section(516, '세션별 검토 결과')
    statuses = ('OK', 'NOT_CHECKED', 'N_A', 'WARN', 'NG', 'FAILED')
    check(set(counts) == set(statuses), 'Unknown design review status')
    p.table(532, [53, 109, 69, 68, 49, 76], [
        (*statuses, '합계'),
        (*(f'{counts[key]:,}' for key in statuses), f"{review['checkCount']:,}"),
    ], right=range(7), height=29)
    p.lines(619, ['검토 실행은 완료됐지만 의무 검토 중 일부가 남아 있다. 전체 상태는 NOT_CHECKED로 보존됐다.',
                  '각 세션의 CSV와 JSON을 행 단위로 비교했다. HTML과 두 데이터 파일은 복원 후에도 일치했다.'])
    p.callout(673, 'PDF_PAGE_LIMIT',
              ['제품은 예상 최소 분량이 한도를 넘을 때 자동 PDF 생성을 막고 HTML 저장을 안내한다.',
               '이 7쪽 문서는 화면과 시험 결과를 별도로 정리한 기록이다. 최종 설계 전달은 차단된다.'], True)

    p.start('CHECKPOINT', '저장 후 다시 연 프로젝트',
            '빈 화면에서 저장 기록을 확인한 뒤 복원을 요청했다. 복원한 해석의 식별자와 변위를 하나씩 대조했다.')
    p.screen('msedge-ui', 'restore', '화면 19   /   Edge UI   /   다시 연 프로젝트에서 확인한 하중과 골조')
    p.section(516, '네 세션의 저장 지점')
    rows = [('세션', '저장 크기 (바이트)', 'SHA-256 앞 16자리', '복원한 기록')]
    for name, label in [('chrome-ui', 'Chrome UI'), ('chrome-native', 'Chrome WebMCP'),
                        ('msedge-ui', 'Edge UI'), ('msedge-native', 'Edge WebMCP')]:
        info = summary['digests'][name]
        rows.append((label, f"{info['byteLength']:,}", info['checkpointSha256'][:16], f"{info['counts']['analyses']}건"))
    p.table(532, [127, 137, 149], rows, right=(1, 3), height=25, size=9.6)
    p.lines(686, ['내장 브라우저에서도 같은 실행 코드로 저장과 복원을 각각 요청하고, 요청을 반복했을 때 같은',
                  f"작업이 반환되는지 확인했다. 세션을 다시 연 뒤 {native['matchedRecords']}건의 변위와 예비검토 집계가 모두 일치했다.",
                  f"별도 중단 시험에서 이전 저장본 보존, 임시 데이터 해제와 변조 거부 등 {len(native['transaction']['checks'])}건을 확인했다."])
    p.text(L, 754, '저장 파일에는 실행 시각이 들어간다. 해시는 세션별 저장 전후 값으로 비교했다.', 9.6, TEAL)

    fixture = node[0]['fixture']
    metrics = [r['metrics'] for r in browsers]
    p.start('PERFORMANCE', '중간 규모 모델의 반복 실행',
            f"절점 {fixture['nodes']}개와 부재 {fixture['members']}개로 구성한 별도 고정 모델에서 1차와 Direct를 연속 실행했다.")
    p.section(158, f"브라우저별 준비 {metrics[0]['warmupCycles']}회, 측정 {metrics[0]['measuredCycles']}회, "
              f"취소 후 재실행 {len(browsers[0]['cancellations'])}회")
    rows = [('관측값', 'Chrome', 'Edge', '허용 상한')]
    for key, name, scale, limit in [
        ('maxProgressGapMs', '최장 진행 알림 간격', 1, '1,000 ms'),
        ('worstFrameP95Ms', '회차별 프레임 간격 p95 중 최댓값', 1, '100 ms'),
        ('displayP95Ms', '결과 표시 시간 p95', 1, '500 ms'),
        ('maxWorkerAckMs', 'Worker의 최장 취소 응답', 1, '2,000 ms'),
        ('maxSettleMs', '최장 취소 완료 시간', 1, '5,000 ms'),
        ('peakManagedBytes', '제품 관리 메모리 최대량', 1024**2, '256 MiB'),
        ('peakWorkingSetBytes', '프로세스 작업 집합 합계 최대량', 1024**2, '1,536 MiB'),
        ('rendererHighWaterBytes', '렌더러별 최고치의 합', 1024**2, '1,536 MiB'),
    ]:
        rows.append((name, *(f'{m[key]/scale:,.1f}' for m in metrics), limit))
    for state, label in [('live', '결과 유지 중'), ('disposed', '해제 후')]:
        slopes = [m['forcedGcRetained'][state]['slopeBytesPerCycle'] for m in metrics]
        rows.append((label + ' 잔류 힙 기울기', *(f'{s:+,.0f}' for s in slopes), '32,768 B/회'))
    p.table(176, [196, 98, 98], rows, right=(1, 2, 3), height=25, size=9.7)
    p.lines(477, ['각 행의 단위는 상한 열을 따른다. p95는 관측값의 95백분위수다. 메모리 정리 후 렌더러와',
                  '모든 활성 Worker의 힙 사용량을 합산했다. 정리 전후의 차이와 회차별 증가 추세를 구분했다.',
                  '프로세스 작업 집합 합계에는 공유 페이지가 두 번 이상 집계될 수 있다.'], 10, MUTED)
    p.section(554, f"Windows의 Node.js {node[0]['environment']['node']} 반복 시험")
    node_rows = [('독립 실행', '중앙값 (초)', '진행 간격 최대 (ms)', '최대 RSS (MiB)', '해제 잔량')]
    for i, data in enumerate(node, 1):
        s = data['summary']
        node_rows.append((str(i) + '회차', f"{s['medianMs']/1000:.2f}", f"{s['maxProgressGapMs']:.1f}",
                          f"{s['maxRSSBytes']/1024**2:,.1f}", str(s['disposeUsedBytes']) + ' B'))
    p.table(572, [84, 93, 134, 118], node_rows, right=(1, 2, 3, 4), height=26, size=9.7)
    flags = ' '.join(node[0]['environment']['flags']) or '기본 설정'
    workers = [sum(len(d['cycles']) + len(d['cancellations']) for d in runs) for runs in (node, defaults)]
    summary0 = node[0]['summary']
    p.lines(704, [f"실행 옵션은 {flags}이다. 각 프로세스에서 준비 {summary0['warmupCycles']}회, 측정 {summary0['measuredCycles']}회와 취소 {len(node[0]['cancellations'])}회를 실시했다.",
                  f'이 표의 Worker {workers[0]}개와 기본 설정으로 별도 재시험한 {workers[1]}개가 모두 정상 종료했다. 최초 진단의',
                  '간헐적 비정상 종료 이력과 두 실행 조건은 PHASE21_VALIDATION.md에 기록했다.'], 10)

    p.start('EVIDENCE', '검증 근거와 적용 한계',
            '측정 후보의 커밋과 네 세션의 비교 해시를 함께 보관해 결과를 다시 확인할 수 있게 했다.')
    p.section(157, 'GitHub 사전 검증')
    p.table(176, [126, 121, 121], [
        ('실행 환경', '기본 검증', 'Phase 19', 'Phase 21'),
        *ci_rows,
    ], right=(1, 2, 3))
    p.text(L, 287, ci['workflow'], 9.7, BLUE, font='Helvetica')
    p.doc.linkURL(ci['workflow'], (L, H-291, R, H-274), relative=0)
    p.section(325, '비교에 사용한 식별자')
    for i, (label, value) in enumerate([
        ('실행 후보 커밋', summary['candidate']),
        ('브라우저에서 읽은 입력의 해시', summary['inputHash']),
        ('물리 결과와 검토 상태를 비교한 SHA-256', summary['paritySha256']),
    ]):
        p.text(L, 354+i*47, label, 10, MUTED, True)
        p.text(L, 372+i*47, value, 9.2, INK, font='Courier')
    p.section(508, '재확인 방법')
    p.lines(536, ['검증 자료 폴더의 capture-qa.json에 세션당 19개 화면의 동작, 기대값, 관측값과 해시가 있다.',
                  '같은 폴더의 projection.json에는 선택한 조합별 원시 변위와 결과 해시, 검토 상태가 있다.',
                  'Chrome과 Edge의 WebMCP 세션에서 원본 세 형식을 끝까지 읽어 전체 해시를 검증했다.',
                  f"내장 브라우저에서는 복원 전후 파일 정보와 각 파일의 처음과 끝 {native['reopened']['chunkCharacters']:,}자씩을 대조했다."])
    p.callout(629, '독립 검토가 필요한 항목',
              ['이 결과는 지정한 CPU 환경과 두 모델에 한정한다. 모든 모델 규모나 GPU 경로의 적합성을',
               '판정하지 않았다. 외부 비교 2건, 독립 파일럿 5건과 최종 구조설계 검토는 별도로 남는다.'], True)
    p.text(L, 749, '검증 자료     verification/evidence/phase21/current/', 10, TEAL, True)
    check(p.number == 7, 'Page count')
    compact_captures(p, compact)
    p.doc.save()


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('pilot', type=Path)
    parser.add_argument('evidence', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--ci', type=Path, help='Directory with the six validation ZIPs')
    parser.add_argument('--compact', action='store_true',
                        help='Lossless extra compression of full RGB images (optional build dependency zopfli)')
    args = parser.parse_args()
    build(args.pilot, args.evidence, args.output, args.ci, compact=args.compact)
