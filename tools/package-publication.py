"""Build new, immutable publication candidates from a committed source tree.
Usage: python tools/package-publication.py OUTPUT_DIRECTORY [EVIDENCE_DIRECTORY] [--phase21-preview]
No .git history, runtime state, third-party source documents or old report exports.
"""
import hashlib
import io
import json
import os
import pathlib
import subprocess
import sys
import tarfile
import zipfile
import zlib
from datetime import datetime, timezone

root = pathlib.Path.cwd()
args = sys.argv[1:]
preview = bool(args) and args[-1] == '--phase21-preview'
if preview:
    args = args[:-1]
if len(args) not in (1, 2):
    raise SystemExit(__doc__)
out = pathlib.Path(args[0]).resolve()
def git(*args):
    return subprocess.check_output(['git', '-c', 'safe.directory=' + root.as_posix(), *args], cwd=root,
        env={**os.environ, 'GIT_LFS_SKIP_SMUDGE': '1', 'GIT_NO_LAZY_FETCH': '1'})
def digest(data):
    return hashlib.sha256(data).hexdigest()
if git('status', '--porcelain', '--untracked-files=no').strip():
    raise SystemExit('Commit tracked changes before packaging.')
identity = {'commit': git('rev-parse', 'HEAD').decode().strip(), 'tree': git('rev-parse', 'HEAD^{tree}').decode().strip(), 'trackedChanges': ''}
files = git('ls-files', '-z').decode().split('\0')
# Exclude reports at the Git boundary before archive can try to download
# unrelated LFS objects. Their paths still appear in the exclusion inventory.
pathspec = ['.', ':(exclude)reports', ':(exclude)output']
if preview:
    pathspec.append(':(exclude)verification/evidence/phase25')
elif any(row.startswith(b'S ') for row in git('ls-files', '-t', '-z', '--', 'verification/evidence/phase25').split(b'\0')):
    raise SystemExit('Historical evidence is absent in this sparse checkout. Use --phase21-preview to omit it.')
out.mkdir(parents=True, exist_ok=False)
with tarfile.open(fileobj=io.BytesIO(git(
        '-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'archive', '--worktree-attributes',
        '--format=tar', 'HEAD', '--', *pathspec))) as tree:
    committed = {p.name: tree.extractfile(p).read() for p in tree.getmembers() if p.isfile()}
# The public RC page checks read these two fixtures directly. Keep reports
# excluded from git archive, including when a sparse checkout omits them.
# Read only the reviewed small HTML blobs, without filters or LFS smudging.
review_pages = {f'reports/rc{n}/index.html': f'tools/elastic/rc{n}-check-page.mjs' for n in (34, 35)}
for name, checker in review_pages.items():
    if name not in files:
        if checker in files:
            raise SystemExit('Missing review page: ' + name)
        continue
    meta, path = git('ls-tree', '-z', 'HEAD', '--', name).rstrip(b'\0').split(b'\t', 1)
    mode, kind, oid = meta.split()
    if mode != b'100644' or kind != b'blob' or path.decode('utf-8') != name:
        raise SystemExit('Expected regular review page: ' + name)
    if not 0 < int(git('cat-file', '-s', oid.decode('ascii'))) <= 1_200_000:
        raise SystemExit('Unexpected review page size: ' + name)
    page = git('cat-file', 'blob', oid.decode('ascii'))
    if not page.decode('utf-8').lstrip().lower().startswith('<!doctype html>'):
        raise SystemExit('Expected HTML in ' + name)
    committed[name] = page
allowed = {'src', 'server', 'desktop', 'native', 'tests', 'tools', 'docs', 'verification', 'samples', '.github', 'assets'}
extensions = {'.js', '.mjs', '.cjs', '.json', '.md', '.txt', '.html', '.css', '.wasm', '.csv', '.yml', '.yaml', '.py', '.ps1', '.bat', '.svg', '.toml', '.rs', '.c', '.h', '.cpp'}
excluded = []
source = {}
for name in sorted(filter(None, files)):
    p = pathlib.PurePosixPath(name)
    reason = None
    if preview and name.startswith('verification/evidence/phase25/'): reason = 'other-phase-archive'
    elif len(p.parts) > 1 and p.parts[0] not in allowed and name not in review_pages: reason = 'not-in-source-allowlist'
    elif any(x in p.parts for x in ('.git', 'node_modules', '__pycache__', 'data', 'secrets', 'tmp')): reason = 'runtime-or-private'
    elif '/references/' in name and p.suffix not in {'.json', '.md'}: reason = 'third-party-source'
    elif p.suffix.lower() not in extensions and name not in {
        '.gitignore', '.gitattributes', '.lfsconfig', 'assets/fonts/phase24/SStructuresSans.ttf',
        'assets/fonts/danb/regular.woff2', 'assets/fonts/danb/bold.woff2', 'assets/fonts/danb/extra-bold.woff2',
        # Reviewed synthetic reports in the optional source ZIP only.
        'verification/evidence/phase21/current/pilot-report.pdf',
        'verification/evidence/rc31/three-storey-danb.pdf',
        'verification/evidence/rc33/three-storey-danb.pdf',
        'verification/evidence/rc33/detail-trial-danb.pdf',
        'verification/evidence/rc34/three-storey-danb.pdf',
        'verification/evidence/rc34/s40-danb.pdf',
        'verification/evidence/rc34/c675-danb.pdf',
        'verification/evidence/rc35/r35-danb.pdf',
        'verification/evidence/rc36/rc36-danb.pdf',
        'verification/evidence/rc36/fit-danb.pdf',
        'verification/evidence/rc37/rc37-danb.pdf',
        'verification/evidence/rc38/rc38-danb.pdf',
    }: reason = 'binary-or-unreviewed-format'
    if reason:
        excluded.append({'path': name, 'reason': reason})
    else:
        source[name] = committed[name]
source['SOURCE-IDENTITY.json'] = (json.dumps(identity, indent=2) + '\n').encode()
agent_files = set(json.loads(source['package.json'])['agentRuntimeFiles'])
if not agent_files or not agent_files.issubset(source):
    raise SystemExit('Missing local agent runtime tools')
runtime = {k: v for k, v in source.items() if k in agent_files or k.startswith(('src/', 'server/', 'docs/user-manual/', 'docs/elastic/', 'assets/fonts/phase24/', 'assets/fonts/danb/')) or k in {'index.html', 'app.html', 'm3.html', 'help.html', 'manual.html', 'guide.html', 'package.json', 'README.md', 'LICENSE.txt', 'config.sample.json', 'SOURCE-IDENTITY.json', 'docs/WEBMCP.md', 'docs/PUBLICATION.md', 'docs/releases/PHASE21_VALIDATION.md', 'docs/releases/DEVELOPMENT_PREVIEW.md', 'tools/backup-data.mjs', 'tools/restore-data.mjs', 'tools/migrate-state.mjs', 'tools/rc31.mjs', 'tools/elastic/rc31-schedules.mjs'}}
def write_member(z, info, data):
    """Keep standard DEFLATE and exact bytes, including all audit files."""
    if len(data) >= 32 * 1024 and info.filename.endswith(('.json', '.csv', '.html')):
        # These tables contain many short matches. Test the filtered
        # strategy for each eligible member instead of dropping evidence.
        def compressor(strategy):
            return zlib.compressobj(9, zlib.DEFLATED, -15, 8, strategy)

        def size(strategy):
            stream = compressor(strategy)
            return len(stream.compress(data)) + len(stream.flush())

        if size(zlib.Z_FILTERED) < size(zlib.Z_DEFAULT_STRATEGY):
            with z.open(info, 'w') as member:
                # CPython zipfile exposes no public strategy argument.
                # Other writers can still write a standard ZIP unchanged.
                if hasattr(member, '_compressor'):
                    member._compressor = compressor(zlib.Z_FILTERED)
                member.write(data)
            return
    z.writestr(info, data, compresslevel=9)


def archive(label, content):
    if label != 'source' and any(name.startswith('reports/') for name in content):
        raise SystemExit('Report in lightweight ' + label + ' package')
    manifest = {'schema': 'sstructures-package-v1', 'source': identity, 'profile': label, 'files': [{'path': p, 'bytes': len(b), 'sha256': digest(b)} for p, b in sorted(content.items())]}
    content = dict(content)
    content['PACKAGE-MANIFEST.json'] = (json.dumps(manifest, indent=2) + '\n').encode()
    target = out / ('s-structures-' + label + '.zip')
    with zipfile.ZipFile(target, 'x', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, data in sorted(content.items()):
            info = zipfile.ZipInfo(name, (2000, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            # Passing a ZipInfo bypasses the archive's default compression level.
            write_member(z, info, data)
    with zipfile.ZipFile(target) as z:
        if z.testzip() is not None or set(z.namelist()) != set(content):
            raise ValueError('Corrupt package or file list')
        for name, data in content.items():
            if z.read(name) != data:
                raise ValueError('Archive content mismatch ' + name)
    return {'file': target.name, 'bytes': target.stat().st_size, 'sha256': digest(target.read_bytes()), 'fileCount': len(content)}
archives = [archive('source', source), archive('runtime', runtime)]
if len(args) == 2:
    evidence_root = pathlib.Path(args[1]).resolve()
    evidence = {p.relative_to(evidence_root).as_posix(): p.read_bytes() for p in evidence_root.rglob('*') if p.is_file()}
    validation = json.loads(evidence['validation.json'])
    if validation['source'] != identity or validation['failed']:
        raise SystemExit('Evidence must pass and match the source commit.')
    archives.append(archive('evidence', evidence))
report = {'builtAt': datetime.now(timezone.utc).isoformat(), 'source': identity, 'archives': archives, 'excluded': excluded,
          'externalQualification': 'NOT_CLAIMED', 'historyIncluded': False, 'publication': 'local-candidate-not-uploaded'}
(out / 'publication.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
(out / 'SHA256SUMS.txt').write_text(''.join(f"{a['sha256']}  {a['file']}\n" for a in archives), encoding='utf-8')
print(json.dumps({'source': identity, 'archives': archives, 'excludedCount': len(excluded)}, indent=2))
