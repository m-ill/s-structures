"""Build a Korean software test record from the four original browser sessions.

Usage: python tools/p21/pilot-report.py <pilot-directory> <evidence-directory> <new-output.pdf>
Requires ReportLab. Use the original PNGs, not the hash-only public catalog.
"""
from hashlib import sha256
from pathlib import Path
import json
import sys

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
    return sha256(path.read_bytes()).hexdigest()


def validate(pilot, evidence):
    summary = read(pilot / 'summary.json')
    can = summary['candidate']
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
    ci = read(evidence / 'ci-artifacts.json')
    check(ci['commit'] == can and ci['status'] == 'success', 'Wrong CI')
    for platform in ('windows', 'ubuntu'):
        for step, expected in [('phase21', 142), ('phase19', 92), ('validation', 13)]:
            entry = ci['artifacts'][step + '-' + platform + '-latest']
            check(entry['passed'] == expected and entry['failed'] == 0, 'Regression failure')
    metrics = []
    for platform in ('chrome', 'edge'):
        data = read(evidence / ('medium-' + platform + '.json'))
        check(data['candidate'] == can and data['ok'], 'M test incomplete')
        check(data['metrics']['measuredCycles'] == 30, 'M sample size')
        metrics.append(data['metrics'])
    node = [read(evidence / ('medium-node' + suffix + '.json')) for suffix in ('', '-repeat2', '-repeat3')]
    check(all(d['candidate'] == can and d['qualified'] for d in node), 'Node test incomplete')
    for suffix in ('', '-repeat2', '-repeat3'):
        default = read(evidence / ('medium-node-default' + suffix + '.json'))
        check(default['candidate'] == can and default['qualified'] and not default['environment']['flags'],
              'Default Node test incomplete')
    native = read(evidence / 'native-iab.json')
    check(native['verifiedGitObjects'] == summary['verifiedGitObjects'], 'In-app runtime differs')
    check(native['inputHash'] == summary['inputHash'], 'Different in-app input')
    proj = read(pilot / 'projection.json')
    check(native['restoredDmax'] == {r['caseId']: r['dmax'] for r in proj['rows']}, 'Result differs')
    return summary, captures, ci, metrics, node, native, proj


class Pages:
    def __init__(self, path, commit, captured):
        self.doc = Canvas(str(path), pagesize=A4, invariant=1, pageCompression=1)
        self.doc.setTitle('S-Structures | Phase 21 개발판 검증 기록')
        self.doc.setAuthor('S-Structures')
        self.commit = commit
        self.captured = captured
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
        self.text(L, 805, '2026.12.21     /     ' + self.commit[:12] + '     /     CPU  f64', 8.7, MUTED, font='Helvetica')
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
        h = A * 960 / 1536
        self.box(L-1, 141, A+2, h+2, LINE)
        self.doc.drawImage(str(path), L, H-142-h, A, h, preserveAspectRatio=True)
        self.text(L, 481, label, 9.2, MUTED)
        self.text(R, 481, 'SHA-256   ' + row['sha256'][:12], 8.4, MUTED, align='right', font='Courier')


def build(pilot, evidence, output):
    check(not output.exists(), 'Use a new output path')
    summary, captures, ci, metrics, node, native, proj = validate(pilot, evidence)
    p = Pages(output, summary['candidate'], captures)
    cases = {r['caseId']: r for r in proj['rows']}

    def displacement(case):
        return f"{cases['A-'+case]['dmax'] * 1000:.6f}"

    p.start('OVERVIEW', '3층 골조의 해석과 복원 검증',
            '동일한 입력을 Chrome과 Edge에서 두 가지 경로로 실행하고 결과와 저장 기록을 대조했다.')
    p.box(L, 149, A, 104, NAVY)
    for i, (value, caption) in enumerate([
        ('4 / 4', '완료한 브라우저 세션'), ('22', '세션당 해석 기록'), ('15,984', '세션당 예비검토 항목'),
    ]):
        x = L+19+i*A/3
        if i:
            p.box(x-19, 167, .7, 68, '#52708B')
        p.text(x, 196, value, 28, WHITE, font='Helvetica-Bold')
        p.text(x, 227, caption, 10.8, '#D8E8F0')
    p.section(292, '어디까지 확인했나')
    p.table(311, [118, 78], [
        ('검증 대상', '결과', '근거'),
        ('수치와 상태', '일치', '1차 20건과 Direct 2건의 물리 결과 및 검토 상태'),
        ('저장과 복원', '일치', '페이지를 다시 연 후 결과 기록과 보고서 해시 대조'),
        ('원본 파일', '완료', 'HTML, JSON, CSV 각 4개 및 세션별 행 대조'),
        ('자동 PDF', '제한', '예상 최소 1,336쪽이 제품 한도 400쪽을 초과'),
        ('최종 설계 전달', '차단', '검토를 마치지 못한 항목 13,332건'),
    ], height=31)
    p.section(542, '실행 환경과 비교 기준')
    for i, env in enumerate(r for r in summary['environments'] if r['route'] == 'ui'):
        label = 'Chrome' if env['channel'] == 'chrome' else 'Edge'
        p.text(L, 570+i*20, label + ' ' + env['version'], 10.6, BLUE, True)
        p.text(L+172, 570+i*20, 'Windows 10 x64   /   1536 x 960   /   UI 및 WebMCP', 10.4)
    p.lines(619, ['화면 조작과 브라우저의 WebMCP 호출을 각각 독립 세션에서 실행했다. 물리 결과와 검토 상태를',
                  '같은 형식으로 변환해 비교하고, 실행 시각이 포함된 원본 파일은 해당 세션 안에서 검증했다.'])
    p.callout(673, '이 기록의 적용 범위',
              ['공개 기록에서 복원한 합성 모델의 소프트웨어 시험이다. 실제 대지와 기존 입력의 일치,',
               '구조안전과 설계 적합성, 외부 해석기 비교 및 독립 검토는 확립되지 않았다.'], True)

    p.start('MODEL', '입력 조건과 복원 범위',
            '이전 시험 보고서의 설명을 토대로 36 m²씩 3개 층을 구성했다. 모든 세션이 같은 파일을 읽었다.')
    p.screen('chrome-ui', 'import', '화면 01   /   Chrome UI   /   복원 입력을 불러온 직후의 모델')
    p.section(516, '시험 모델의 가정')
    p.table(532, [108], [
        ('구분', '모델에 적용한 값'),
        ('기하와 구속', '층고 3.6 / 3.0 / 3.0 m, 절점 24개, 고정 지점 6개, 강체 다이어프램 3개'),
        ('부재와 하중', 'RC 기둥 18개, 보 21개, 하중 138개, 조합 20개, 자중은 한 번만 반영'),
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
                  f'이전 기록에 나온 {displacement("MAX-EY-N")} mm는 복원 모델에서 음의 Y 방향 조합 MAX-EY-N에 해당한다.',
                  'Direct Y에는 양의 방향 MAX-EY-P가 사용되므로 그 조합의 1차 결과를 기준으로 삼았다.'])
    p.text(L, 749, '비교 대상에는 부재력, 반력, 절점 변위와 수렴 상태가 포함된다.', 10, TEAL)

    p.start('REVIEW', '예비검토 결과와 출력 한도',
            '20개 조합을 한 번씩 검토했다. Direct 결과가 있는 두 조합에서는 해당 결과를 선택했다.')
    p.screen('chrome-native', 'product-pdf', '화면 17   /   Chrome WebMCP   /   검토 집계와 자동 PDF 제한 안내')
    p.section(516, '세션별 검토 결과')
    counts = proj['review']['summary']['counts']
    p.table(532, [90, 105, 87, 87], [
        ('OK', 'NOT_CHECKED', 'N_A', 'NG', '합계'),
        tuple(f'{n:,}' for n in [counts['OK'], counts['NOT_CHECKED'], counts['N_A'], counts['NG'], sum(counts.values())]),
    ], right=(0, 1, 2, 3, 4), height=29)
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
                  '작업이 반환되는지 확인했다. 세션을 다시 연 뒤 22건의 변위와 예비검토 집계가 모두 일치했다.',
                  '별도 중단 시험에서 이전 저장본 보존, 임시 데이터 해제와 변조 거부 등 8건을 확인했다.'])
    p.text(L, 754, '저장 파일에는 실행 시각이 들어간다. 해시는 세션별 저장 전후 값으로 비교했다.', 9.6, TEAL)

    p.start('PERFORMANCE', '중간 규모 모델의 반복 실행',
            '125개 절점과 260개 부재로 구성한 별도 고정 모델에서 1차와 Direct를 연속 실행했다.')
    p.section(158, '브라우저별 준비 10회, 측정 30회, 취소 후 재실행 3회')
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
    p.section(554, 'Windows의 Node.js 24.16.0 반복 시험')
    node_rows = [('독립 실행', '중앙값 (초)', '진행 간격 최대 (ms)', '최대 RSS (MiB)', '해제 잔량')]
    for i, data in enumerate(node, 1):
        s = data['summary']
        node_rows.append((str(i) + '회차', f"{s['medianMs']/1000:.2f}", f"{s['maxProgressGapMs']:.1f}",
                          f"{s['maxRSSBytes']/1024**2:,.1f}", str(s['disposeUsedBytes']) + ' B'))
    p.table(572, [84, 93, 134, 118], node_rows, right=(1, 2, 3, 4), height=26, size=9.7)
    flags = ' '.join(node[0]['environment']['flags']) or '기본 설정'
    p.lines(704, [f'실행 옵션은 {flags}이다. 각 프로세스에서 준비 3회, 측정 5회와 취소 3회를 실시했다.',
                  '이 표의 Worker 33개와 기본 설정으로 별도 재시험한 33개가 모두 정상 종료했다. 최초 진단의',
                  '간헐적 비정상 종료 이력과 두 실행 조건은 PHASE21_VALIDATION.md에 기록했다.'], 10)

    p.start('EVIDENCE', '검증 근거와 적용 한계',
            '측정 후보의 커밋과 네 세션의 비교 해시를 함께 보관해 결과를 다시 확인할 수 있게 했다.')
    p.section(157, 'GitHub 사전 검증')
    p.table(176, [126, 121, 121], [
        ('실행 환경', '기본 검증', 'Phase 19', 'Phase 21'),
        ('Windows', '13 / 13', '92 / 92', '142 / 142'),
        ('Ubuntu', '13 / 13', '92 / 92', '142 / 142'),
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
                  '내장 브라우저에서는 복원 전후 파일 정보와 각 파일의 처음과 끝 12,000자씩을 대조했다.'])
    p.callout(629, '독립 검토가 필요한 항목',
              ['이 결과는 지정한 CPU 환경과 두 모델에 한정한다. 모든 모델 규모나 GPU 경로의 적합성을',
               '판정하지 않았다. 외부 비교 2건, 독립 파일럿 5건과 최종 구조설계 검토는 별도로 남는다.'], True)
    p.text(L, 749, '검증 자료     verification/evidence/phase21/current/', 10, TEAL, True)
    check(p.number == 7, 'Page count')
    p.doc.save()


if __name__ == '__main__':
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    build(*map(Path, sys.argv[1:]))
