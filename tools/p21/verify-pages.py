"""Compare a trusted local Pages build to the public preview after deployment.

Usage: python tools/p21/verify-pages.py NEWLY_BUILT_SITE
The complete manifests must match. Then check the files needed for the
Phase 21 browser workflow, including served JS, CSS dependencies, WASM and font.
"""
import hashlib
import json
from pathlib import Path
import sys
from urllib.parse import quote
from urllib.request import Request, urlopen


BASE = 'https://m-ill.github.io/s-structures/'
CRITICAL = [
    'SOURCE-IDENTITY.json', 'RELEASE-STATUS.json', 'index.html',
    'docs/releases/DEVELOPMENT_PREVIEW.md', 'docs/releases/PHASE21_VALIDATION.md',
    'docs/elastic/RC34.md', 'docs/elastic/RC34-C675.md', 'reports/rc34/index.html', 'reports/rc35/index.html',
    'verification/evidence/rc34/three-storey-danb.pdf', 'verification/evidence/rc34/s40-danb.pdf',
    'verification/evidence/rc34/c675-danb.pdf',
    'docs/elastic/RC37.md', 'verification/evidence/rc37/rc37-danb.pdf',
    'src/ui/rc37/index.html', 'src/ui/rc37/main.js', 'src/ui/rc37/worker.js',
    'src/ui/rc37/review.css', 'src/ui/rc37/views.js', 'src/ui/rc37/explorer.js',
    'src/design/rc31/rc37Model.js', 'src/design/rc31/rc37Scope.js', 'src/design/rc31/rc37Joints.js',
    'src/design/rc31/rc37Strength.js', 'src/design/rc31/rc37Mesh.js', 'src/design/rc31/rc37Reference.js',
    'src/design/rc31/rc37Review.js', 'src/design/rc31/rc37Files.js', 'src/design/rc31/rc37Packet.js',
    'src/report/danb/rc37Report.js', 'src/report/danb/rc37Diagrams.js',
    'docs/elastic/RC36.md', 'verification/evidence/rc36/rc36-danb.pdf',
    'src/ui/rc36/index.html', 'src/ui/rc36/main.js', 'src/ui/rc36/worker.js', 'src/ui/rc36/review.css',
    'src/ui/rc36/example.js', 'src/ui/rc36/check.js', 'src/ui/rc36/views.js', 'src/ui/rc36/explorer.js',
    'src/design/rc31/rc36Review.js', 'src/design/rc31/rc36Position.js', 'src/design/rc31/rc36Restraint.js',
    'src/design/rc31/rc36Ties.js', 'src/design/rc31/rc36Capacity.js', 'src/report/danb/rc36Report.js',
    'docs/elastic/RC35.md', 'verification/evidence/rc35/r35-danb.pdf',
    'src/ui/rc35/index.html', 'src/ui/rc35/open.js', 'src/ui/rc35/worker.js', 'src/ui/rc35/screen.css',
    'src/design/rc31/rc35Review.js', 'src/design/rc31/rc35Deep.js', 'src/design/rc31/rc35Bands.js',
    'src/design/rc31/rc35Five.js', 'src/design/rc31/rc35FoundationRecord.js',
    'src/report/danb/rc35Report.js', 'src/report/danb/rc35BandPlot.js',
    'docs/elastic/RC31.md', 'src/ui/rc31Desk.js', 'src/ui/rc31Worker.js',
    'src/design/rc31/workflow.js', 'src/design/rc31/analysis.js',
    'src/design/rc31/review.js', 'src/report/danb/rc31Report.js',
    'src/compute/adapters/elasticProductionAdapter.js',
    'src/compute/runtime/workerClient.js', 'src/compute/runtime/analysisWorker.js',
    'src/compute/product/analysisProductService.js',
    'src/compute/product/elasticAnalysisService.js',
    'src/compute/product/elasticReviewService.js',
    'src/compute/product/workflowCheckpoint.js',
    'src/compute/product/workflowResults.js',
    'src/core/analysisRunRecord.js', 'src/core/stableHash.js',
    'src/metadata/practicalDesignLimits.js', 'src/report/phase22/browserReviewPdf.js',
    'src/solver/domain/constraintSystem.js', 'src/solver/pdelta/secondOrder.js',
    'src/solver/pdelta/stability.js', 'src/ui/indexBridge.js',
    'src/ui/indexDesignReview.js', 'src/ui/phase7AnalysisRecords.js',
    'src/ui/webmcp/checkpointJobs.js', 'src/ui/webmcp/workflowTools.js', 'src/ui/webmcp/register.js', 'src/ui/m3.css',
    'src/nonlinear/equilibrium/backends/phase8_solver.wasm',
    'assets/fonts/phase24/SStructuresSans.ttf',
]


def fetch(path, commit, bound):
    url = BASE + quote(path) + '?verify=' + commit
    request = Request(url, headers={'Cache-Control': 'no-cache', 'Accept-Encoding': 'identity'})
    with urlopen(request, timeout=45) as response:
        if response.geturl() != url or response.status != 200:
            raise ValueError('Unexpected response for ' + path)
        return response.read(bound + 1)


def verify(site):
    manifest = (site / 'PACKAGE-MANIFEST.json').read_bytes()
    expected = json.loads(manifest)
    identity = expected['source']
    commit = identity['commit']
    if identity['trackedChanges'] or fetch('PACKAGE-MANIFEST.json', commit, len(manifest)) != manifest:
        raise ValueError('Deployed manifest does not match this clean build')
    by_path = {row['path']: row for row in expected['files']}
    checked = {}
    for path in CRITICAL:
        row = by_path[path]
        data = fetch(path, commit, row['bytes'])
        digest = hashlib.sha256(data).hexdigest()
        if digest != row['sha256'] or len(data) != row['bytes'] or data != (site / path).read_bytes():
            raise ValueError('Wrong content or size for ' + path)
        if path == 'SOURCE-IDENTITY.json' and json.loads(data) != identity:
            raise ValueError('Deployed source is different')
        if path == 'RELEASE-STATUS.json':
            status = json.loads(data)
            if (status['source'] != identity or status['channel'] != 'development-preview'
                    or status['engineeringQualification'] != 'NOT_ESTABLISHED'
                    or status['qualificationGrantedByDeployment'] is not False):
                raise ValueError('Wrong preview qualification')
        checked[path] = digest
    return {'url': BASE, 'source': identity, 'filesInManifest': len(expected['files']),
            'manifestSha256': hashlib.sha256(manifest).hexdigest(),
            'downloadedFiles': len(checked), 'sha256': checked}


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python tools/p21/verify-pages.py NEWLY_BUILT_SITE')
    print(json.dumps(verify(Path(sys.argv[1])), indent=2))
