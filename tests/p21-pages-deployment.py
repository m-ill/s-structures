"""Run the privileged inline Pages step with synthetic credentials and offline HTTP."""
from contextlib import redirect_stderr, redirect_stdout
import http.client
import io
import json
import os
from pathlib import Path
import signal
import textwrap
import unittest
from unittest.mock import patch


WORKFLOW = Path(__file__).resolve().parents[1] / '.github/workflows/pages.yml'
API = 'api.github.com'
ISSUER = 'pipelines.actions.githubusercontent.com'
BASE = '/repos/example/s-structures/pages/deployments'
STATUS = BASE + '/456'
CANCEL = STATUS + '/cancel'
OIDC = 'synthetic-oidc-token'
ENV = {
    'GH_TOKEN': 'synthetic-github-token', 'PAGES_ARTIFACT_ID': '123',
    'GITHUB_REPOSITORY': 'example/s-structures', 'GITHUB_SHA': 'a' * 40,
    'GITHUB_REF': 'refs/heads/main', 'GITHUB_API_URL': 'https://' + API,
    'ACTIONS_ID_TOKEN_REQUEST_URL': f'https://{ISSUER}/job/idtoken?api-version=2.0',
    'ACTIONS_ID_TOKEN_REQUEST_TOKEN': 'synthetic-request-token',
}
SECRETS = [ENV['GH_TOKEN'], ENV['ACTIONS_ID_TOKEN_REQUEST_TOKEN'], OIDC]
SENSITIVE = {'message': 'do not log ' + ' '.join(SECRETS)}


class UnexpectedNetwork(BaseException):
    """Escape even broad error handling in the workflow under test."""


class Response(io.BytesIO):
    def __init__(self, status, payload):
        super().__init__(payload if isinstance(payload, bytes) else json.dumps(payload).encode())
        self.status = status
        self.headers = {}

    def getheader(self, name, default=None):
        return self.headers.get(name, default)


class PagesDeployment(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        workflow = WORKFLOW.read_text('utf-8')
        deploy = workflow.split('\n  deploy:\n', 1)[1]
        step = deploy.split('      - name: Deploy checked development preview\n', 1)[1]
        header, script = step.split('        run: |\n', 1)
        if 'shell: python3 -I {0}' not in header or 'actions/checkout' in deploy:
            raise AssertionError('Deploy must use isolated inline Python without a checkout')
        cls.script = compile(textwrap.dedent(script), str(WORKFLOW), 'exec')

    def exercise(self, polls=(), *, env=None, token=None, create=None, cancel=None,
                 interrupt=None, jump=False, success=False, status_path=STATUS):
        requests, delays, handlers = [], [], {}
        clock = [0]
        statuses = iter(polls)

        def sleep(seconds):
            delays.append(seconds)
            clock[0] += 10000 if jump == 'sleep' else seconds
            if interrupt and len(delays) == 1:
                handlers[interrupt](interrupt, None)

        class Connection:
            def __init__(self, host, *args, **kwargs):
                self.host = host

            def request(self, method, url, body=None, headers=None, **kwargs):
                if len(requests) >= 100:
                    raise UnexpectedNetwork('Unbounded retry loop')
                auth = {k.lower(): v for k, v in (headers or {}).items()}.get('authorization')
                requests.append((self.host, method, url, auth, body))
                if self.host == ISSUER and method == 'GET' and url == '/job/idtoken?api-version=2.0':
                    self.reply = token or (200, {'value': OIDC})
                elif self.host == API and (method, url) == ('POST', BASE):
                    self.reply = create or (200, {'id': 456})
                elif self.host == API and (method, url) == ('GET', status_path):
                    self.reply = next(statuses, (503, SENSITIVE))
                    if jump == 'response':
                        clock[0] += 10000
                elif self.host == API and (method, url) == ('POST', status_path + '/cancel'):
                    self.reply = cancel or (204, b'')
                else:
                    raise UnexpectedNetwork('Unexpected deployment endpoint')

            def getresponse(self):
                if isinstance(self.reply, Exception):
                    raise self.reply
                return Response(*self.reply)

            def close(self):
                pass

        out, err = io.StringIO(), io.StringIO()
        code = 0
        with (patch.dict(os.environ, {**ENV, **(env or {})}, clear=True),
              patch.object(http.client, 'HTTPSConnection', Connection),
              patch('socket.create_connection', side_effect=UnexpectedNetwork),
              patch('socket.getaddrinfo', side_effect=UnexpectedNetwork),
              patch('signal.signal', side_effect=lambda sig, handler: handlers.update({sig: handler})),
              patch('time.sleep', side_effect=sleep), patch('time.monotonic', side_effect=lambda: clock[0]),
              redirect_stdout(out), redirect_stderr(err)):
            try:
                exec(self.script, {'__name__': '__main__'})
            except SystemExit as exc:
                code = exc.code or 0
        self.assertEqual(code == 0, success)
        for secret in SECRETS:
            self.assertNotIn(secret, out.getvalue() + err.getvalue() + str(code))
        self.assertEqual('Pages deployed' in out.getvalue(), success)
        if success:
            self.assertIn(ENV['GITHUB_SHA'], out.getvalue())
            self.assertIn('artifact 123', out.getvalue())
        paths = [r[2] for r in requests]
        self.assertLessEqual(sum(r[0] == ISSUER for r in requests), 1)
        self.assertLessEqual(paths.count(BASE), 1)
        self.assertLessEqual(paths.count(status_path + '/cancel'), 1)
        self.assertTrue(all(0 < seconds <= 30 for seconds in delays))
        for host, method, path, auth, body in requests:
            key = 'GH_TOKEN' if host == API else 'ACTIONS_ID_TOKEN_REQUEST_TOKEN'
            self.assertEqual(auth, 'Bearer ' + ENV[key])
            for secret in SECRETS:
                self.assertNotIn(secret, path)
            if path == BASE:
                self.assertEqual(json.loads(body), {'artifact_id': 123, 'pages_build_version': ENV['GITHUB_SHA'],
                                                   'oidc_token': OIDC, 'environment': 'github-pages'})
            else:
                self.assertFalse(body)
        return paths, delays

    def test_deploy_and_poll_to_success(self):
        paths, delays = self.exercise([(200, {'status': 'queued'}), (200, {'status': 'succeed'})],
                                      success=True)
        self.assertEqual(paths, ['/job/idtoken?api-version=2.0', BASE, STATUS, STATUS])
        self.assertEqual(delays, [5, 7.5])

    def test_commit_format_deployment_id(self):
        url = BASE + '/' + 'b'*40
        paths, _ = self.exercise([(200, {'status': 'succeed'})], create=(200, {'id': 'b'*40}),
                                 status_path=url, success=True)
        self.assertEqual(paths[1:], [BASE, url])

    def test_inputs_fail_before_authentication(self):
        for key, value in [('GITHUB_REF', 'refs/heads/other'), ('GITHUB_API_URL', 'https://invalid.example'),
                           ('GITHUB_SHA', 'abc'), ('GITHUB_REPOSITORY', 'other/../repo'),
                           ('GITHUB_REPOSITORY', 'owner/..'), ('GITHUB_REPOSITORY', 'owner/.'),
                           ('PAGES_ARTIFACT_ID', '0'), ('PAGES_ARTIFACT_ID', '-2'),
                           ('PAGES_ARTIFACT_ID', '1.3'), ('GH_TOKEN', ''),
                           ('ACTIONS_ID_TOKEN_REQUEST_TOKEN', ''), ('GH_TOKEN', '  '),
                           ('ACTIONS_ID_TOKEN_REQUEST_TOKEN', '   '),
                           ('ACTIONS_ID_TOKEN_REQUEST_URL', 'http://invalid.example/token'),
                           ('ACTIONS_ID_TOKEN_REQUEST_URL', 'https://user:pass@invalid.example/token'),
                           ('ACTIONS_ID_TOKEN_REQUEST_URL', 'https://invalid.example/token#fragment')]:
            with self.subTest(key=key, value=value):
                self.assertEqual(self.exercise(env={key: value})[0], [])

    def test_token_failure_never_creates_deployment(self):
        for reply in [(401, SENSITIVE), (302, SENSITIVE), (200, {}), (200, b'not json'), (200, []),
                      (200, {'value': 3}), (200, {'value': ''}), (200, {'value': ' '}),
                      (200, {'value': 'x'*65536})]:
            with self.subTest(reply=reply[0]):
                self.assertEqual(len(self.exercise(token=reply)[0]), 1)

    def test_create_is_never_replayed(self):
        for reply in [(401, SENSITIVE), (503, SENSITIVE), (200, {}), (200, {'id': '../wrong'}),
                      (200, {'id': '0'}), (200, {'id': 'https://invalid.example'}),
                      TimeoutError(SENSITIVE['message'])]:
            with self.subTest(reply=type(reply)):
                self.assertEqual(self.exercise(create=reply)[0][1:], [BASE])

    def test_transient_poll_failure_recovers(self):
        for reply in [(404, SENSITIVE), (408, SENSITIVE), (429, SENSITIVE), (503, SENSITIVE),
                      (200, b'invalid json'), TimeoutError(SENSITIVE['message'])]:
            with self.subTest(reply=type(reply)):
                paths, delays = self.exercise([reply, (200, {'status': 'succeed'})], success=True)
                self.assertEqual(paths[1:], [BASE, STATUS, STATUS])
                self.assertEqual(delays, [5, 7.5])

    def test_error_limit_cancels_known_deployment(self):
        for reply in [(404, SENSITIVE), (503, SENSITIVE), (200, {'status': 'unknown_status'}),
                      (200, {'status': 'not_found'}), (200, {'status': 'deployment_attempt_error'})]:
            with self.subTest(reply=reply[0]):
                paths, _ = self.exercise([reply] * 10 + [(200, {'status': 'succeed'})])
                self.assertEqual(paths[1:], [BASE] + [STATUS]*10 + [CANCEL])

    def test_terminal_failures_do_not_retry_or_cancel_completed_deployments(self):
        for status in ['deployment_failed', 'deployment_content_failed', 'deployment_cancelled', 'deployment_lost']:
            with self.subTest(status=status):
                paths, _ = self.exercise([(200, {'status': status, **SENSITIVE})])
                self.assertEqual(paths[1:], [BASE, STATUS])

    def test_refusals_cancel_immediately(self):
        for code in [301, 401, 403]:
            with self.subTest(code=code):
                paths, _ = self.exercise([(code, {'status': 'succeed', **SENSITIVE})])
                self.assertEqual(paths[1:], [BASE, STATUS, CANCEL])

    def test_timeout_cancels_pending_deployment(self):
        for status in ['building', 'success', 'succeeded']:
            with self.subTest(status=status):
                paths, delays = self.exercise([(200, {'status': status})]*50)
                self.assertEqual(paths[-1], CANCEL)
                self.assertEqual(sum(delays), 600)

    def test_deadline_prevents_late_success(self):
        for jump in ['sleep', 'response']:
            with self.subTest(jump=jump):
                paths, _ = self.exercise([(200, {'status': 'succeed'})], jump=jump)
                expected = [BASE, CANCEL] if jump == 'sleep' else [BASE, STATUS, CANCEL]
                self.assertEqual(paths[1:], expected)

    def test_interruption_cancels_before_first_status(self):
        for sig in [signal.SIGINT, signal.SIGTERM]:
            with self.subTest(signal=sig):
                paths, _ = self.exercise(interrupt=sig, cancel=(503, SENSITIVE))
                self.assertEqual(paths[1:], [BASE, CANCEL])


if __name__ == '__main__':
    unittest.main()
