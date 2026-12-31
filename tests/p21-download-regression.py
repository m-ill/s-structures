"""Offline checks for the Phase 21 GitHub artifact installer."""
import base64
from copy import deepcopy
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
from random import Random
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import warnings
import zipfile
import zlib


ROOT = Path(__file__).resolve().parents[1]


def load_tool(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / f'tools/p21/{name}.py')
    tool = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tool)
    return tool


installer = load_tool('download-regression')
packing = load_tool('package-preview')
checker = load_tool('verify-publication')
MANIFEST = (ROOT / installer.MANIFEST).read_bytes()
FILES = installer.allowed_files(json.loads(MANIFEST))
REPO = 'example/s-structures'
SHA = 'a' * 40
RUN = {'id': 123, 'event': 'push', 'name': 'Public validation', 'path': '.github/workflows/verify.yml',
       'head_branch': 'main', 'head_sha': SHA, 'status': 'completed', 'conclusion': 'success',
       'repository': {'id': 432, 'full_name': REPO}, 'head_repository': {'id': 432, 'full_name': REPO}}
SOURCE = {'id': 123, 'repository_id': 432, 'head_repository_id': 432, 'head_branch': 'main', 'head_sha': SHA}


def make_zip(names, data=b'example', mode=None):
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as archive, warnings.catch_warnings():
        warnings.simplefilter('ignore', UserWarning)  # Deliberate duplicate path.
        for name in names:
            entry = zipfile.ZipInfo(name)
            if mode is not None:
                entry.external_attr = mode << 16
            archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)
    return out.getvalue()


def metadata(raw):
    return {'size_in_bytes': len(raw), 'digest': 'sha256:' + hashlib.sha256(raw).hexdigest()}


RAW = make_zip(sorted(FILES))


class RegressionDownloads(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.out = Path(temp.name) / 'p21'
        self.run = deepcopy(RUN)
        self.items = [dict(name=name, id=i, expired=False, workflow_run=deepcopy(SOURCE), **metadata(RAW))
                      for i, name in enumerate(installer.ARTIFACTS, 1)]
        self.response = {'total_count': 2, 'artifacts': self.items}
        self.archives = {1: RAW, 2: RAW}
        self.requested = []

    def request(self, endpoint, limit=None):
        self.requested.append(endpoint)
        if endpoint == f'repos/{REPO}/actions/runs/123':
            return json.dumps(self.run).encode()
        if endpoint == f'repos/{REPO}/actions/runs/123/artifacts?per_page=100':
            return json.dumps(self.response).encode()
        for i, raw in self.archives.items():
            if endpoint == f'repos/{REPO}/actions/artifacts/{i}/zip':
                self.assertEqual(limit, self.items[i-1]['size_in_bytes'])
                return raw
        self.fail('Unexpected API request')

    def download(self, run_id='123', sha=SHA, token='test'):
        env = {'GH_TOKEN': token, 'GITHUB_REPOSITORY': REPO, 'GITHUB_SHA': sha}
        with patch.dict(os.environ, env), patch.object(installer, 'api', self.request), \
                patch.object(installer, 'git', side_effect=[SHA.encode(), MANIFEST]):
            return installer.download(run_id, self.out)

    def test_exact_files_for_push_and_manual(self):
        for event in ('push', 'workflow_dispatch'):
            with self.subTest(event=event):
                self.run['event'] = event
                self.out = self.out.with_name(event)
                self.items[0]['archive_download_url'] = 'https://invalid.example/not-used'
                self.assertEqual(set(self.download()), set(installer.ARTIFACTS))
                self.assertEqual({p.name for p in self.out.iterdir()}, set(installer.ARTIFACTS))
                for folder in self.out.iterdir():
                    self.assertEqual({p.name for p in folder.iterdir()}, FILES)
                    self.assertTrue(all(p.read_bytes() == b'example' for p in folder.iterdir()))

    def test_workflow_metadata(self):
        for key, value in [('id', 124), ('status', 'queued'), ('conclusion', 'failure'),
                           ('event', 'pull_request'), ('head_branch', 'work-branch'), ('head_sha', 'b'*40),
                           ('name', 'Another workflow'), ('path', '.github/workflows/phase21.yml'),
                           ('head_repository', {'id': 432, 'full_name': 'other/repo'}),
                           ('head_repository', {'id': 1234, 'full_name': REPO}),
                           ('repository', {'id': 432, 'full_name': 'other/repo'})]:
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                installer.validation_run({**RUN, key: value}, REPO, SHA, 123)

    def test_artifact_identity_and_limits(self):
        changes = [('id', -1), ('id', 2), ('id', True), ('expired', True), ('name', installer.ARTIFACTS[1]),
                   ('name', 'phase21-ubuntu-OLD'), ('size_in_bytes', 0), ('size_in_bytes', installer.ZIP_LIMIT+1),
                   ('digest', 'sha256:not-a-digest'), ('digest', 'sha1:' + '0'*40)]
        for key in SOURCE:
            changes.append(('workflow_run', {**SOURCE, key: 'invalid'}))
        for key, value in changes:
            response = deepcopy(self.response)
            response['artifacts'][0][key] = value
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                installer.select_artifacts(response, SOURCE)

    def test_complete_listing(self):
        with self.assertRaises(ValueError):
            installer.select_artifacts({'total_count': 3, 'artifacts': self.items}, SOURCE)
        with self.assertRaises(ValueError):
            installer.select_artifacts({'total_count': 1, 'artifacts': self.items[:1]}, SOURCE)
        self.items.append({'id': 5, 'name': 'phase19-ubuntu-latest'})
        self.response['total_count'] = 3
        self.assertEqual(set(installer.select_artifacts(self.response, SOURCE)), set(installer.ARTIFACTS))

    def test_no_partial_result_after_bad_second_download(self):
        for raw in (RAW[:-1], RAW[:-1] + b'1'):
            self.archives[2] = raw
            with self.assertRaisesRegex(ValueError, 'ZIP (length|digest) mismatch'):
                self.download()
            self.assertEqual(list(self.out.parent.iterdir()), [])
        self.archives[2] = make_zip(sorted(FILES) + ['unexpected.log'])
        self.items[1].update(metadata(self.archives[2]))
        with self.assertRaisesRegex(ValueError, 'ZIP path'):
            self.download()
        self.assertEqual(list(self.out.parent.iterdir()), [])

    def test_reject_paths_and_special_files(self):
        names = {'validation.json', '01-test.mjs.log'}
        invalid = [make_zip(['validation.json', name]) for name in
                   ['validation.json', '../file.log', '/file.log', 'C:/file.log', r'dir\file.log',
                    'subdir/', '01-test.mjs.log:stream', '01-TEST.mjs.log', '.hidden']]
        invalid.extend([make_zip(names, mode=mode | 0o755)
                        for mode in (stat.S_IFLNK, stat.S_IFDIR, stat.S_IFIFO)])
        invalid.extend([make_zip(names, data=b''), make_zip(names) + b'extra', b'prefix' + make_zip(names)])
        for i, raw in enumerate(invalid):
            with self.subTest(index=i), self.assertRaises(ValueError):
                installer.install_zip(raw, metadata(raw), names, self.out)
            self.assertFalse(self.out.exists())

    def test_expanded_size(self):
        names = {'validation.json', '01-test.mjs.log', '02-test.mjs.log'}
        raw = make_zip(names, data=b'x' * (3 * installer.MIB))
        self.assertLess(len(raw), installer.ZIP_LIMIT)
        self.assertEqual(installer.EXPANDED_LIMIT, 8 * installer.MIB)
        with self.assertRaisesRegex(ValueError, 'expanded'):
            installer.install_zip(raw, metadata(raw), names, self.out)
        self.assertFalse(self.out.exists())

    def test_large_second_artifact_rejected_before_either_zip(self):
        self.assertEqual(installer.ZIP_LIMIT, 1024 * 1024)
        self.items[1]['size_in_bytes'] = installer.ZIP_LIMIT + 1
        with self.assertRaisesRegex(ValueError, 'artifact size'):
            self.download()
        self.assertEqual(len(self.requested), 2)
        self.assertFalse(any(endpoint.endswith('/zip') for endpoint in self.requested))
        self.assertFalse(self.out.exists())

    def test_response_stream_stops_after_first_excess_byte(self):
        for limit in (61568, installer.ZIP_LIMIT, 2 * installer.MIB):
            with self.subTest(limit=limit), patch.object(installer.subprocess, 'Popen') as popen:
                process = popen.return_value.__enter__.return_value
                process.stdout = io.BytesIO(b'A' * (limit + 8192))
                process.poll.return_value = None
                with self.assertRaisesRegex(ValueError, 'response length'):
                    installer.api('example', limit)
                self.assertEqual(process.stdout.tell(), limit + 1)
                process.kill.assert_called_once()
                process.wait.assert_not_called()

    def test_exact_stream_and_failed_gh(self):
        with patch.object(installer.subprocess, 'Popen') as popen:
            process = popen.return_value.__enter__.return_value
            process.stdout = io.BytesIO(RAW)
            process.wait.return_value = 0
            self.assertEqual(installer.api('example', len(RAW)), RAW)
            process.stdout.seek(0)
            process.wait.return_value = 1
            with self.assertRaisesRegex(ValueError, 'API request failed'):
                installer.api('example', len(RAW))

    def test_refuse_reuse(self):
        self.out.mkdir()
        existing = self.out / 'keep'
        existing.write_bytes(b'intact')
        with self.assertRaisesRegex(ValueError, 'must be new'):
            self.download()
        self.assertEqual(existing.read_bytes(), b'intact')

    def test_checkout_and_inputs(self):
        for kwargs in ({'run_id': '123/other'}, {'run_id': '0'}, {'sha': 'b'*40}, {'token': ''}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                self.download(**kwargs)
        self.assertFalse(self.out.exists())

    def test_only_source_includes_both_review_pages(self):
        pages = {'reports/rc34/index.html', 'reports/rc35/index.html'}
        checker.verify_review_pages('source', pages | {'src/main.js'})
        for name in pages:
            with self.assertRaisesRegex(ValueError, 'review pages'):
                checker.verify_review_pages('source', pages - {name})
        with self.assertRaisesRegex(ValueError, 'review pages'):
            checker.verify_review_pages('source', pages | {'reports/rc35/private.html'})
        for profile in ('runtime', 'evidence'):
            checker.verify_review_pages(profile, {'src/main.js'})
            with self.assertRaisesRegex(ValueError, 'review pages'):
                checker.verify_review_pages(profile, pages)

    def test_sparse_packaging_omits_history(self):
        # A tiny local Git repository, with no remote and no large fixtures.
        repo = self.out.parent / 'fixture'
        repo.mkdir()
        env = {k: v for k, v in os.environ.items() if not k.upper().startswith('GIT_')}
        env.update(GIT_ALLOW_PROTOCOL='', GIT_CONFIG_NOSYSTEM='1',
                   GIT_CONFIG_GLOBAL=str(self.out.parent / 'no-global-config'))

        def git(*args):
            return subprocess.check_output(['git', *args], cwd=repo, env=env)

        git('init', '-q')
        omitted = ['verification/evidence/phase25/old.json', 'output/old.json',
                   'verification/evidence/rc35/not-approved.pdf',
                   'verification/evidence/rc36/fit-danb-other.pdf',
                   'verification/evidence/rc37/unreviewed.pdf',
                   'reports/rc35/private.html', 'reports/rc34/index.html.old',
                   'reports/rc350/index.html', 'reports/rc35/nested/index.html',
                   'reports/representative-building-calculation-packages/example/calculation-package.json']
        # Runtime files must come from the committed tree even when the
        # working copy has no tools, manual or report assets checked out.
        agent = 'tools/sstructures-agent.mjs'
        runtime = {
            'src/main.js': b'{}',
            'package.json': json.dumps({'agentRuntimeFiles': [agent]}).encode(),
            agent: b'export const agent = true;',
            'docs/elastic/README.md': b'Elastic analysis',
            'docs/elastic/RC31.md': b'RC31 workflow',
            'tools/rc31.mjs': b'export const rc31 = true;',
            'tools/elastic/rc31-schedules.mjs': b'// RC31 schedules',
            'assets/fonts/danb/regular.woff2': b'wOF2-fixture',
            'assets/fonts/danb/OFL.txt': b'License fixture',
        }
        sample = json.dumps([hashlib.sha256(str(i).encode()).hexdigest()
                             for i in range(2000)]).encode()
        audit = 'verification/evidence/deflate-sample.json'
        source = {**runtime, audit: sample, 'tools/dev-only.mjs': b'export const dev = true;',
                  'tools/elastic/rc34-check-page.mjs': b'// Check 34',
                  'tools/elastic/rc35-check-page.mjs': b'// Check 35',
                  'reports/rc34/index.html': b'<!doctype html><title>34</title>',
                  'reports/rc35/index.html': b'<!doctype html><title>35</title>',
                  'verification/evidence/rc36/fit-danb.pdf': b'%PDF-1.4\r\n\x00fixture\r\n%%EOF\n',
                  'verification/evidence/rc37/rc37-danb.pdf': b'%PDF-1.4\r\n\x00rc37\r\n%%EOF\n',
                  'verification/evidence/rc35/r35-danb.pdf': b'%PDF-1.7\r\n\x00binary\r\n%%EOF\n'}
        files = {**source, **dict.fromkeys(omitted, b'{}')}
        for name, data in files.items():
            target = repo / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        git('add', '--', *files)
        git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Fixture')
        git('sparse-checkout', 'set', 'src')
        absent = set(files) - {'src/main.js', 'package.json'}
        self.assertTrue(all(not (repo / name).exists() for name in absent))
        cmd = [sys.executable, str(ROOT / 'tools/package-publication.py'), str(self.out)]
        result = subprocess.run(cmd, cwd=repo, env=env, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b'--phase21-preview', result.stderr)
        self.assertFalse(self.out.exists())
        subprocess.check_output([*cmd, '--phase21-preview'], cwd=repo, env=env)
        index = json.loads((self.out / 'publication.json').read_bytes())
        self.assertEqual({r['path'] for r in index['excluded']}, set(omitted))
        original = deepcopy(index['excluded'])
        packing.compact_exclusions(index)
        self.assertEqual(checker.exclusion_paths(index, files), set(omitted))
        self.assertEqual(index['exclusionSha256'], hashlib.sha256(
            json.dumps(original, sort_keys=True, separators=(',', ':')).encode()).hexdigest())
        for kind, expected in [('source', source), ('runtime', runtime)]:
            with zipfile.ZipFile(self.out / f's-structures-{kind}.zip') as z:
                self.assertCountEqual(z.namelist(), [*expected, 'PACKAGE-MANIFEST.json', 'SOURCE-IDENTITY.json'])
                if kind == 'source':
                    self.assertEqual(z.read(audit), sample)
                    self.assertEqual(z.getinfo(audit).compress_type, zipfile.ZIP_DEFLATED)
                    self.assertLess(z.getinfo(audit).compress_size, len(zlib.compress(sample, 9)) - 6)
                for name, data in expected.items():
                    self.assertEqual(z.read(name), data, name)
        self.assertTrue(all(not (repo / name).exists() for name in absent))

        # Even an allowed path must contain real HTML. An LFS pointer is
        # neither a usable offline fixture nor a reason to fetch a document.
        page = 'reports/rc35/index.html'
        git('sparse-checkout', 'add', 'reports/rc35')
        (repo / page).write_bytes(b'version https://git-lfs.github.com/spec/v1\noid sha256:' + b'0' * 64 + b'\nsize 42\n')
        git('add', '--', page)
        git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Bad fixture')
        bad = [*cmd[:-1], str(self.out.parent / 'bad-page'), '--phase21-preview']
        result = subprocess.run(bad, cwd=repo, env=env, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b'Expected HTML in reports/rc35/index.html', result.stderr)

    def test_exclusion_indexes_and_legacy_formats(self):
        # Root file, UTF-8 paths, nested directories and two reasons in one folder.
        names = ['.local', 'docs/a', 'docs/b', 'docs/c/d', 'docs/문서'] + [
            f'verification/evidence/phase25/audit/audit-{i:03}.json' for i in range(100)]
        paths = set(names)
        records = [{'path': n, 'reason': 'b' if n == 'docs/b' else 'a'} for n in names]
        current = {'excluded': records}
        self.assertEqual(checker.exclusion_paths(current, paths), paths)
        packing.compact_exclusions(current)
        self.assertNotIn('excluded', current)
        groups = current['exclusionGroups']
        labels = current['exclusionReasons']
        restored = [{'path': p + name, 'reason': labels[i]} for p, i, files in groups for name in files]
        self.assertEqual(sorted(restored, key=lambda r: r['path']), records)
        self.assertEqual(checker.exclusion_paths(current, paths), paths)
        legacy = {'excluded': [{'path': r['path'], 'reason': labels.index(r['reason'])} for r in records],
                  'exclusionReasons': labels, 'exclusionSha256': current['exclusionSha256']}
        self.assertEqual(checker.exclusion_paths(legacy, paths), paths)
        self.assertLess(len(json.dumps(current)), len(json.dumps(legacy)))
        with self.assertRaisesRegex(ValueError, 'Unknown'):
            checker.exclusion_paths(current, paths - {'docs/b'})
        for fields in ({'excluded': []}, {'exclusionSha256': '0' * 64}, {'exclusionReasons': labels[::-1]},
                       {'exclusionGroups': groups[1:]}, {'exclusionGroups': groups[::-1]},
                       {'exclusionGroups': [groups[0], *groups]},
                       {'exclusionGroups': [['', 0, ['.local', '.local']], *groups[1:]]},
                       {'exclusionGroups': [['', 0, ['docs/a']], *groups[1:]]},
                       {'exclusionGroups': [['', 1, ['.local']], *groups[1:]]},
                       {'exclusionGroups': [['', False, ['.local']], *groups[1:]]},
                       {'exclusionGroups': [['', -1, ['.local']], *groups[1:]]},
                       {'exclusionGroups': [['', 2, ['.local']], *groups[1:]]}):
            with self.subTest(fields=list(fields)), self.assertRaises(ValueError):
                checker.exclusion_paths({**current, **fields}, paths)

    def test_large_exclusion_inventory_fits_both_archives_without_dropping_records(self):
        # Exercise the RC36 budget with the same record count and synthetic filenames.
        records = [{'path': f'output/검토/{i:05d}-frame-comparison-cases-2026-12-26.json',
                    'reason': 'retained' if i % 2 else 'binary'} for i in range(6077)]
        paths = {v['path'] for v in records}
        report = {'excluded': records}
        packing.compact_exclusions(report)
        value = report['exclusionGroupsZlibBase64']
        self.assertNotIn('exclusionGroups', report)
        self.assertNotIn('excluded', report)
        groups = json.loads(zlib.decompress(base64.b64decode(value, validate=True)))
        restored = [{'path': p + name, 'reason': report['exclusionReasons'][index]}
                    for p, index, names in groups for name in names]
        self.assertEqual(sorted(restored, key=lambda r: r['path']), records)
        self.assertEqual(checker.exclusion_paths(report, paths), paths)
        # Runtime, both platforms' evidence and the small metadata fields.
        fixed = 6199776 + 1903412 + 2048
        with self.assertRaisesRegex(ValueError, 'download size budget'):
            packing.check_download_budget(fixed + len(json.dumps(groups, separators=(',', ':')).encode()), 23289965)
        packing.check_download_budget(fixed + len(json.dumps(report).encode()), 23289965)
        for extra in ({'excluded': []}, {'exclusionGroups': []}, {'exclusionSha256': '0' * 64},
                      {'exclusionReasons': ['binary', 'different']}):
            with self.subTest(mismatch=list(extra)), self.assertRaises(ValueError):
                checker.exclusion_paths({**report, **extra}, paths)
        with self.assertRaisesRegex(ValueError, 'Unknown'):
            checker.exclusion_paths(report, paths - {records[-1]['path']})

    def test_invalid_or_oversized_compressed_exclusions(self):
        field = 'exclusionGroupsZlibBase64'
        original = {'excluded': [{'path': 'a', 'reason': 'private'}]}
        packing.compact_exclusions(original)
        groups = original.pop('exclusionGroups')
        stream = zlib.compress(json.dumps(groups).encode())

        def encoded(data):
            return base64.b64encode(data).decode('ascii')

        self.assertEqual(checker.exclusion_paths({**original, field: encoded(stream)}, {'a'}), {'a'})
        for i, bad in enumerate([None, '', 0, '*', 'A' * (1024**2 + 1),
                                 encoded(stream[:-1]), encoded(stream + b'extra'), encoded(stream * 2),
                                 encoded(zlib.compress(b'[')), encoded(zlib.compress(b'{}')),
                                 encoded(zlib.compress(b' ' * (4 * 1024**2) + json.dumps(groups).encode())),
                                 encoded(zlib.compress(json.dumps(groups * 2).encode()))]):
            with self.subTest(case=i), self.assertRaises(ValueError):
                checker.exclusion_paths({**original, field: bad}, {'a'})

    def test_reserved_header_budget_is_enforced_for_each_download(self):
        limit, source = 8 * 1024**2 - 8192, 24 * 1024**2 - 8192
        packing.check_download_budget(limit, source)
        for small, large in [(limit + 1, source), (limit, source + 1)]:
            with self.assertRaisesRegex(ValueError, 'download size budget'):
                packing.check_download_budget(small, large)

    def test_manifest_binding(self):
        tests = json.loads(MANIFEST)['tests']
        for values in (tests[:141], tests + tests[:1], tests + ['tests/../other.mjs']):
            with self.assertRaises(ValueError):
                installer.allowed_files({'tests': values})


class PreviewArtifactSizes(unittest.TestCase):
    def test_preflight_counts_streams_headers_and_expansion(self):
        # Source is intentionally incompressible. Repeating the inner ZIP
        # headers in the preview has the opposite effect on its download.
        payload = make_zip(['proof.bin'], Random(44).randbytes(512 * 1024))
        self.assertGreater(len(zlib.compress(payload, 6)) - 6, len(payload))
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            files = dict.fromkeys(packing.PREVIEW_FILES, b'{}\n')
            files['s-structures-runtime.zip'] = make_zip([f'src/script{i}.js' for i in range(250)])
            files['s-structures-evidence.zip'] = make_zip(['validation.json'])
            files['s-structures-source.zip'] = payload
            for name, content in files.items():
                (folder / name).write_bytes(content)

            def size(names):
                # Local header, name twice, data descriptor, central record,
                # raw DEFLATE bytes and a single end-of-directory record.
                return 22 + sum(30 + 2 * len(k) + 16 + 46 + len(zlib.compress(files[k], 6)) - 6 for k in names)

            preview, source = size(packing.PREVIEW_FILES), size(packing.SOURCE_FILES)
            self.assertLess(preview, sum(len(files[k]) for k in packing.PREVIEW_FILES))
            self.assertGreater(source, len(payload))
            self.assertEqual(packing.preflight_downloads(folder), (preview, source))
            for field, limit in [('PREVIEW_LIMIT', preview), ('SOURCE_LIMIT', source)]:
                with patch.object(packing, field, limit - 1), self.assertRaisesRegex(ValueError, 'download size budget'):
                    packing.preflight_downloads(folder)
            (folder / 'unlisted').write_bytes(b'unexpected')
            with self.assertRaisesRegex(ValueError, 'upload file'):
                packing.preflight_downloads(folder)
            (folder / 'unlisted').unlink()
            (folder / 'publication.json').unlink()
            with self.assertRaisesRegex(ValueError, 'upload file'):
                packing.preflight_downloads(folder)

    def test_upload_steps_match_preflight(self):
        workflow = (ROOT / '.github/workflows/pages.yml').read_text(encoding='utf-8')
        steps = workflow.split('      - name: ')
        for key, name, paths in [('preview', 'phase21-development-preview', packing.PREVIEW_FILES),
                                 ('source', 'phase21-preview-source', packing.SOURCE_FILES)]:
            step, = [part for part in steps if f'          name: {name}\n' in part]
            self.assertIn(f'id: {key}\n', step)
            self.assertIn('archive: true', step)
            self.assertIn('compression-level: 6', step)
            self.assertEqual([s.split('/publication/')[1] for s in step.splitlines() if '/publication/' in s],
                             list(paths))
            for output in ('artifact-id', 'artifact-digest'):
                self.assertIn(f'steps.{key}.outputs.{output}', workflow)
        self.assertLess(workflow.index('--check-uploads'), workflow.index('\n  build:\n'))
        self.assertIn('needs: preview-checks', workflow)

    def setUp(self):
        self.env = {'GH_TOKEN': 'dummy-preview-secret', 'GITHUB_API_URL': 'https://api.github.com',
                    'GITHUB_REPOSITORY': REPO, 'GITHUB_RUN_ID': '123', 'GITHUB_SHA': SHA,
                    'PREVIEW_ARTIFACT_ID': '10', 'SOURCE_ARTIFACT_ID': '11',
                    'PREVIEW_ARTIFACT_DIGEST': 'c' * 64, 'SOURCE_ARTIFACT_DIGEST': 'sha256:' + 'd' * 64}
        self.items = [dict(id=index, name=name, workflow_run=deepcopy(SOURCE), expired=False,
                           size_in_bytes=limit, digest='sha256:' + letter * 64)
                      for index, name, letter, limit in [(10, 'phase21-development-preview', 'c', packing.PREVIEW_LIMIT),
                                                         (11, 'phase21-preview-source', 'd', packing.SOURCE_LIMIT)]]

    def check(self, events=()):
        pending = iter(events)
        self.requests, self.delays = [], []
        test = self

        class Connection:
            def __init__(self, host, timeout):
                test.assertEqual(host, 'api.github.com')
                test.assertLessEqual(timeout, 20)

            def request(self, method, path, headers):
                test.assertEqual(method, 'GET')
                test.assertEqual(headers['Authorization'], 'Bearer ' + test.env['GH_TOKEN'])
                self.index = [f'/repos/{REPO}/actions/artifacts/{i}' for i in (10, 11)].index(path)
                test.requests.append(self.index)

            def getresponse(self):
                event = next(pending, 200)
                if isinstance(event, Exception):
                    raise event
                if isinstance(event, bytes):
                    raw, event = event, 200
                else:
                    raw = json.dumps(test.items[self.index]).encode() if event == 200 else b'private response'
                response = io.BytesIO(raw)
                response.status = event
                return response

            def close(self):
                pass

        with patch.object(packing, 'HTTPSConnection', Connection), patch.object(packing, 'sleep', self.delays.append):
            return packing.uploaded_downloads(self.env)

    def test_both_sizes_and_temporary_network_failures(self):
        expected = packing.PREVIEW_LIMIT, packing.SOURCE_LIMIT
        self.assertEqual(self.check(), expected)
        self.assertEqual(self.requests, [0, 1])
        self.assertEqual(self.check([TimeoutError(), 404, 503, 200, packing.HTTPException(), 429, 200]), expected)
        self.assertEqual(self.requests, [0, 0, 0, 0, 1, 1, 1])
        self.assertEqual(self.delays, [1, 2, 4, 1, 2])
        with self.assertRaisesRegex(ValueError, 'after retries'):
            self.check([OSError('private response')] * 8)
        self.assertEqual(len(self.requests), 5)
        for bad in [301, 401, 403, b'{', b'X' * 65537]:
            with self.assertRaises(ValueError) as caught:
                self.check([bad])
            self.assertNotIn('private response', str(caught.exception))
            self.assertNotIn(self.env['GH_TOKEN'], str(caught.exception))
            self.assertEqual(self.requests, [0])

    def test_fail_closed_for_upload_size_and_identity(self):
        for item in self.items:
            for field, value in [('size_in_bytes', item['size_in_bytes'] + 1), ('size_in_bytes', True),
                                 ('size_in_bytes', '17'), ('size_in_bytes', 0), ('size_in_bytes', None),
                                 ('expired', True), ('name', 'other'), ('id', 1), ('digest', 'sha256:' + 'e' * 64),
                                 ('workflow_run', None), ('workflow_run', dict(SOURCE, head_sha='b' * 40)),
                                 ('workflow_run', dict(SOURCE, id=124))]:
                with self.subTest(name=item['name'], field=field, value=value), \
                        patch.dict(item, {field: value}), self.assertRaises(ValueError):
                    self.check()
        for key, value in [('GH_TOKEN', ''), ('GITHUB_REPOSITORY', 'example/..'), ('SOURCE_ARTIFACT_ID', '10'),
                           ('PREVIEW_ARTIFACT_ID', '10/zip'), ('SOURCE_ARTIFACT_DIGEST', 'broken'),
                           ('GITHUB_API_URL', 'https://invalid.example')]:
            with patch.dict(self.env, {key: value}), self.assertRaises(ValueError):
                self.check()
            self.assertEqual(self.requests, [])


if __name__ == '__main__':
    unittest.main()
