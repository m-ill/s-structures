"""Build a static Pages artifact from canonical committed bytes, never local state.

Usage: python tools/build-pages.py NEW_OUTPUT_DIRECTORY
The Node server and project persistence require the downloadable local runtime.
"""
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tarfile
from pages_asset_validation import validate_pages_assets

root = Path.cwd()


def git(*args):
    return subprocess.check_output(
        ['git', '-c', 'safe.directory=' + root.as_posix(), *args], cwd=root,
        env={**os.environ, 'GIT_LFS_SKIP_SMUDGE': '1', 'GIT_NO_LAZY_FETCH': '1'})


if git('status', '--porcelain', '--untracked-files=no').strip():
    raise SystemExit('Commit tracked changes before building Pages.')
out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=False)
identity = {
    'commit': git('rev-parse', 'HEAD').decode().strip(),
    'tree': git('rev-parse', 'HEAD^{tree}').decode().strip(),
    'trackedChanges': '',
}
roots = {'index.html', 'app.html', 'm3.html', 'help.html', 'manual.html', 'guide.html', 'LICENSE.txt', 'docs/releases/DEVELOPMENT_PREVIEW.md',
         'docs/releases/PHASE21_VALIDATION.md', 'docs/elastic/RC31.md',
         'docs/elastic/RC34.md', 'docs/elastic/RC34-C675.md', 'reports/rc34/index.html', 'reports/rc35/index.html',
         'docs/elastic/RC35.md', 'docs/elastic/RC36.md', 'docs/elastic/RC37.md', 'docs/elastic/RC38.md'}
roots.update('docs/elastic/RC38-' + name + '.md' for name in (
    'anchors', 'audit-ci', 'mesh', 'official', 'references', 'restraint', 'shear'))
roots.update('docs/checks/' + name for name in (
    'rc38-complete.html', 'RC38-limits.md', 'RC38-tolerance.md', 'RC38-tolerance-strength.md', 'RC38-transfer.md'))
roots.update({'docs/elastic/RC39.md', 'docs/checks/rc39-joints.html'})
roots.update({'docs/elastic/PROJECT_DESIGN.md', 'docs/checks/PROJECT_DESIGN.md', 'docs/checks/RC40-checkpoint.md'})
roots.update({'docs/elastic/RC40.md', 'docs/checks/rc40.html'})
roots.update('docs/checks/RC40-' + name + '.md' for name in (
    'alternatives', 'contacts', 'development', 'excess', 'joint-transfer', 'oblique', 'raft',
    'robust', 'scope', 'screen', 'solvers', 'tilt'))
roots.update('docs/checks/RC39-' + name + '.md' for name in (
    'anchors', 'cage', 'robust', 'transfer', 'foundation', 'diaphragm', 'dense', 'passive', 'material', 'thick',
    'axes', 'jig', 'tail', 'grid', 'arcs', 'bowed', 'mixed', 'grades', 'heights'))
extensions = {'.js', '.mjs', '.json', '.html', '.css', '.wasm', '.svg', '.md', '.txt', '.csv'}
font_assets = {'assets/fonts/phase24/SStructuresSans.ttf', 'assets/fonts/phase24/OFL.txt', 'assets/fonts/phase24/provenance.json'}
font_assets.update('assets/fonts/danb/' + name for name in
                   ('regular.woff2', 'bold.woff2', 'extra-bold.woff2', 'OFL.txt'))
# Public synthetic reports are available on demand. No report is preloaded.
rc34_pdfs = {'verification/evidence/rc34/' + name for name in ('three-storey-danb.pdf', 's40-danb.pdf', 'c675-danb.pdf')}
review_pdfs = rc34_pdfs | {'verification/evidence/rc35/r35-danb.pdf', 'verification/evidence/rc36/rc36-danb.pdf'}
review_pdfs.add('verification/evidence/rc37/rc37-danb.pdf')
review_pdfs.add('verification/evidence/rc38/rc38-danb.pdf')
review_pdfs.update({'reports/rc39/rc39-danb.pdf', 'reports/rc39/rc39-field.pdf'})
review_assets = review_pdfs | {
    'reports/opensees/' + name for name in
    ('index.html', 'report.js', 'report.css', 'report.pdf', 'report.tex', 'cases.json')
} | {
    'verification/opensees/' + name for name in
    ('run.py', 'frame_cases.py', 'membrane_cases.py', 'plate-inputs.json', 'results.json')
}
files = {}
# Retain the published OpenSees review. Exclude LFS calculation packages
# before git archive materializes any of their files.
with tarfile.open(fileobj=io.BytesIO(git(
        '-c', 'core.autocrlf=false', '-c', 'core.eol=lf',
        'archive', '--worktree-attributes', '--format=tar', 'HEAD', '--', *sorted(roots | review_pdfs), 'src', 'docs/user-manual',
        'assets/fonts/phase24', 'assets/fonts/danb', 'reports/opensees', 'verification/opensees'))) as archive:
    for item in archive.getmembers():
        path = PurePosixPath(item.name)
        allowed = item.name in roots or item.name in font_assets or item.name.startswith(('src/', 'docs/user-manual/'))
        private = any(p in {'data', 'secrets', 'tmp', 'node_modules', '__pycache__'} for p in path.parts)
        review_file = (item.name in review_assets
                       or (str(path.parent) == 'reports/opensees/figures' and path.suffix == '.jpg')
                       or (str(path.parent) == 'verification/opensees/models' and path.suffix == '.json'))
        if item.isfile() and not private and (review_file or (allowed and (path.suffix.lower() in extensions or item.name in font_assets))):
            files[item.name] = archive.extractfile(item).read()
required = {
    'index.html', 'src/ui/indexBridge.js', 'src/ui/webmcp/register.js',
    'src/ui/indexRuntimeAdapter.js', 'src/metadata/numericVersions.js',
    'src/solver/elastic/stages.js', 'src/nonlinear/runtime/analysisWorker.js',
    'src/ui/rc31Desk.js', 'src/ui/rc31Worker.js', 'src/design/rc31/workflow.js',
    'src/report/danb/rc31Report.js', 'docs/elastic/RC31.md',
    'src/ui/rc36/index.html', 'src/ui/rc36/worker.js', 'src/ui/rc36/main.js', 'src/ui/rc36/example.js',
    'src/design/rc31/rc36Review.js', 'src/report/danb/rc36Report.js',
    'src/ui/rc39/index.html', 'src/ui/rc39/worker.js', 'src/ui/rc39/main.js', 'src/ui/rc39/views.js',
    'src/ui/rc39/review.css', 'src/design/rc39/reference.js', 'src/report/danb/rc39Report.js',
    'src/ui/rc38/index.html', 'src/ui/rc38/worker.js', 'src/ui/rc38/main.js', 'src/ui/rc38/views.js',
    'src/design/rc31/rc38Review.js', 'src/design/rc31/rc38Reference.js', 'src/report/danb/rc38Report.js',
    'src/ui/rc37/index.html', 'src/ui/rc37/worker.js', 'src/ui/rc37/main.js',
    'src/design/rc31/rc37Review.js', 'src/design/rc31/rc37Reference.js', 'src/report/danb/rc37Report.js',
    'src/ui/rc35/index.html', 'src/ui/rc35/worker.js', 'src/design/rc31/rc35Review.js',
    'src/report/danb/rc35Report.js', 'src/nonlinear/equilibrium/backends/phase8_solver.wasm',
}
required |= font_assets
required |= review_assets | roots
if not required <= files.keys():
    raise SystemExit(f'Missing required browser assets: {sorted(required - files.keys())}')
validate_pages_assets(files)
files['SOURCE-IDENTITY.json'] = (json.dumps(identity, indent=2) + '\n').encode()
files['RELEASE-STATUS.json'] = (json.dumps({
    'schema': 'sstructures-release-status-v1',
    'channel': 'development-preview',
    'source': identity,
    'engineeringQualification': 'NOT_ESTABLISHED',
    'qualificationGrantedByDeployment': False,
    'policy': 'docs/releases/DEVELOPMENT_PREVIEW.md',
}, indent=2) + '\n').encode()
files['.nojekyll'] = b''
manifest = {
    'schema': 'sstructures-package-v1', 'profile': 'github-pages-static', 'source': identity,
    'files': [{'path': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}
              for name, data in sorted(files.items())],
}
files['PACKAGE-MANIFEST.json'] = (json.dumps(manifest, indent=2) + '\n').encode()
for name, data in sorted(files.items()):
    target = out / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
print(json.dumps({'source': identity, 'fileCount': len(files), 'output': str(out)}, indent=2))
