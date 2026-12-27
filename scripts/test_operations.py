"""Synthetic status/incident and private HTTP boundary checks."""
import ast
from datetime import datetime, timedelta, timezone
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import urllib.request
import urllib.error

s = importlib.util.spec_from_file_location('operations', Path(__file__).with_name('operations.py'))
ops = importlib.util.module_from_spec(s)
s.loader.exec_module(ops)


class OperationsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.current = datetime(2026, 11, 3, 12, tzinfo=timezone.utc)

    def receipt(self, **extra):
        r = {'status': 'verified-offhost-copy-and-disposable-restore', 'source_commit': 'a'*40, 'sha256':'b'*64, 'completed_at_utc': self.current.isoformat(), 'restore_verified': True, 'member_checksums_verified': True, 'saved_image_ids_verified': True, **extra}
        p = self.root/'receipt.json'
        p.write_text(json.dumps(r))
        return p

    def test_receipts_require_evidence_and_expire(self):
        p = self.receipt()
        self.assertEqual(ops.receipt_check('mac-backup', 'Mac', p, self.current)['state'], 'ok')
        self.assertEqual(ops.receipt_check('mac-backup', 'Mac', p, self.current+timedelta(hours=37))['state'], 'action')
        self.assertEqual(ops.receipt_check('mac-backup', 'Mac', p, self.current-timedelta(hours=1))['state'], 'unknown')
        for change in [{'restore_verified': False}, {'status': 'captured'}, {'completed_at_utc': 'invalid'}]:
            p = self.receipt(**change)
            self.assertEqual(ops.receipt_check('mac-backup', 'Mac', p, self.current)['state'], 'unknown')

    def test_cloud_copy_needs_actual_readback_not_just_an_upload(self):
        p = self.receipt(status='verified-offsite-parts')
        self.assertEqual(ops.receipt_check('cloud-backup', 'Drive', p, self.current)['state'], 'unknown')
        r = json.loads(p.read_text())
        r.update({k: True for k in ['all_downloaded_parts_verified', 'downloaded_manifest_verified', 'full_archive_sha256_verified', 'owner_only_metadata_verified', 'cms_authenticated_decryption_verified']})
        p.write_text(json.dumps(r))
        self.assertEqual(ops.receipt_check('cloud-backup', 'Drive', p, self.current)['state'], 'ok')

    def test_independent_watch_alerts_when_publisher_stops_and_recovers(self):
        captured = datetime(2026, 11, 7, 7, 30, tzinfo=timezone.utc)
        proof = self.receipt(
            status='verified-offsite-parts', captured_at_utc=captured.isoformat(),
            completed_at_utc=(captured + timedelta(minutes=45)).isoformat(),
            all_downloaded_parts_verified=True, downloaded_manifest_verified=True,
            full_archive_sha256_verified=True, owner_only_metadata_verified=True,
            cms_authenticated_decryption_verified=True,
        )
        cursor = self.root/'watch.json'
        received = self.root/'received.jsonl'
        config = {
            'timezone': 'America/New_York', 'offsite_receipt': str(proof),
            'notify_command': [sys.executable, '-c',
                'import sys; open(sys.argv[1], "a").write(sys.stdin.read())', str(received)],
        }
        def watch(hours, minutes):
            # No backup publisher runs during this simulated overnight window.
            ops.watch_offsite(config, cursor, datetime(2026, 11, 8, hours, minutes, tzinfo=timezone.utc))

        watch(8, 59)  # 03:59 local
        self.assertFalse(received.exists())
        command = config['notify_command']
        config['notify_command'] = [sys.executable, '-c', 'raise SystemExit(1)']
        with self.assertRaises(subprocess.CalledProcessError):
            watch(9, 0)  # 04:00 local
        self.assertFalse(cursor.exists())
        config['notify_command'] = command
        watch(9, 0)
        watch(9, 15)
        watch(9, 30)
        watch(10, 0)
        receipt = json.loads(proof.read_text())
        receipt.update(captured_at_utc='2026-11-08T07:30:00Z', completed_at_utc='2026-11-08T10:01:00Z')
        proof.write_text(json.dumps(receipt))
        watch(10, 2)
        watch(10, 15)
        self.assertEqual([json.loads(line)['state'] for line in received.read_text().splitlines()],
                         ['missed', 'critical', 'recovered'])

    def test_remote_snapshot_staleness_and_failed_probe_never_recover_a_check(self):
        remote = {'checked_at_utc': (self.current-timedelta(hours=1)).isoformat(), 'checks': [ops.check('app-services','App','ok','private')]}
        with patch.object(ops.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, json.dumps(remote).encode())):
            result = ops.collect({'remote_snapshot':['synthetic']}, self.current)
        self.assertEqual(result['checks'][0]['state'], 'action')
        self.assertEqual(result['checks'][1]['state'], 'unknown')
        out = self.root/'status.json'
        ops.record({'checked_at_utc':self.current.isoformat(),'checks':[ops.check('app-services','App','action','down')]}, out)
        ops.record({'checked_at_utc':self.current.isoformat(),'checks':[]}, out)
        self.assertEqual(ops.read_json(self.root/'incidents.json')['open']['app-services']['state'], 'unknown')

    def test_incidents_deduplicate_and_record_one_recovery(self):
        out = self.root/'status.json'
        def put(state):
            ops.record({'checked_at_utc':self.current.isoformat(),'checks':[ops.check('space','Storage',state,'changing detail')]}, out)
        put('action'); put('action')
        self.assertEqual(len(ops.read_json(self.root/'incidents.json')['changes']), 1)
        put('ok'); put('ok')
        self.assertEqual([x['state'] for x in ops.read_json(self.root/'incidents.json')['changes']], ['action', 'recovered'])
        self.assertEqual(out.stat().st_mode & 0o777, 0o600)

    def test_private_config_rejects_symlink_and_broad_permissions(self):
        p = self.root/'config.json'; p.write_text('{}'); p.chmod(0o644)
        with self.assertRaises(ValueError): ops.private_config(p)
        p.chmod(0o600)
        q = self.root/'link'; q.symlink_to(p)
        with self.assertRaises(ValueError): ops.private_config(q)

    def test_capture_receipt_cannot_hide_a_missing_or_changed_archive(self):
        (self.root/'archives').mkdir();p=self.root/'LATEST.json';r={'status':'encrypted-capture-awaiting-copied-restore','sha256':'a'*64,'archive':'synthetic.cms','bytes':9,'captured_at_utc':self.current.isoformat()};p.write_text(json.dumps(r))
        c={'capture_latest':str(p)}
        self.assertEqual(ops.collect(c,self.current)['checks'][0]['state'],'unknown')
        (self.root/'archives/synthetic.cms').write_bytes(b'synthetic')
        self.assertEqual(ops.collect(c,self.current)['checks'][0]['state'],'ok')
        (self.root/'archives/synthetic.cms').write_bytes(b'changed')
        self.assertEqual(ops.collect(c,self.current)['checks'][0]['state'],'unknown')

    def test_local_evidence_overrides_remote_copy_without_duplicate_rows(self):
        p=self.receipt(restore_verified=False)
        remote={'checked_at_utc':self.current.isoformat(),'checks':[ops.check('mac-backup','Old Mac proof','ok','older proof')]}
        with patch.object(ops.subprocess,'run',return_value=subprocess.CompletedProcess([],0,json.dumps(remote).encode())):
            result=ops.collect({'remote_snapshot':['synthetic'],'receipts':{'mac-backup':{'path':str(p),'label':'Mac'}}},self.current)
        rows=[c for c in result['checks'] if c['id']=='mac-backup']
        self.assertEqual(len(rows),1);self.assertEqual(rows[0]['state'],'unknown')

    def test_latest_pointer_cannot_escape_approved_receipt_root(self):
        pointer=self.root/'latest.json';pointer.write_text(json.dumps({'receipt':'../outside.json'}))
        with self.assertRaises(ValueError):ops.receipt_path({'latest':str(pointer),'root':str(self.root)})
        target=self.receipt();pointer.write_text(json.dumps({'receipt':target.name}))
        self.assertEqual(ops.receipt_path({'latest':str(pointer),'root':str(self.root)}),target.resolve())

    def test_sync_excludes_personal_contents_paths_and_extra_fields(self):
        p=self.receipt(collection_contents='secret-data',owner_password='never-transfer',
                       captured_at_utc=self.current.isoformat())
        cloud=self.root/'cloud.json';r=json.loads(p.read_text());r['status']='verified-offsite-parts';r.update({k:True for k in ['all_downloaded_parts_verified','downloaded_manifest_verified','full_archive_sha256_verified','owner_only_metadata_verified','cms_authenticated_decryption_verified']});cloud.write_text(json.dumps(r))
        config={'receipts':{'mac-backup':{'path':str(p),'label':'Mac'},'cloud-backup':{'path':str(cloud),'label':'Drive'}},'evidence_root':'/private/synthetic','evidence_ssh':['synthetic']}
        with patch.object(ops.subprocess,'run',return_value=subprocess.CompletedProcess([],0)) as run:
            ops.sync_evidence(config)
        code=run.call_args.kwargs['input'].decode()
        self.assertNotIn('secret-data',code);self.assertNotIn('never-transfer',code);self.assertNotIn('collection_contents',code)
        self.assertIn("'offsite.json':", code)
        r['sha256'] = 'c' * 64
        cloud.write_text(json.dumps(r))
        with patch.object(ops.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0)) as run:
            ops.sync_evidence(config)
        self.assertNotIn("'offsite.json':", run.call_args.kwargs['input'].decode())

    def test_http_has_only_fixed_routes_host_guard_and_no_config_disclosure(self):
        config = self.root/'config.json'; config.write_text('{}'); config.chmod(0o600)
        report = self.root/'report.html'; report.write_text('<h1>Synthetic report</h1>')
        output = self.root/'status.json'
        process = subprocess.Popen([sys.executable, str(Path(__file__).with_name('operations.py')), 'serve', '--config',str(config),'--output',str(output),'--report',str(report)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.addCleanup(lambda: process.poll() is None and process.terminate())
        try:
            url = process.stdout.readline().strip().split('#')[0]
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with opener.open(url) as response: self.assertIn(b'Synthetic report', response.read())
            for suffix, code in [('config.json',404), ('../config.json',404)]:
                with self.assertRaises(urllib.error.HTTPError) as error: opener.open(url+suffix)
                self.assertEqual(error.exception.code, code)
                error.exception.close()
            request = urllib.request.Request(url, headers={'Host':'untrusted.invalid'})
            with self.assertRaises(urllib.error.HTTPError) as error: opener.open(request)
            self.assertEqual(error.exception.code,403)
            error.exception.close()
        finally:
            process.terminate(); process.wait(timeout=5)
            process.stdout.close(); process.stderr.close()


# Stands in for the worker's docker CLI. It accepts only the pinned socket and the
# read-only commands the probe needs, and answers from docker.json beside it.
FAKE_DOCKER = r"""import json, sys
with open(__file__ + '.json') as source:
    state = json.load(source)
args = sys.argv[1:]
if args[:2] != ['--host', 'unix:///var/run/docker.sock'] or state['fail'] == args[2]:
    sys.exit(1)
args = args[2:]
if args == ['info', '--format', '{{.Name}}']:
    print(state['engine'])
elif args[0] == 'inspect' and len(args) == 2:
    print(json.dumps([state['containers'][args[1]]]))
elif args[0] == 'exec' and len(args) == 5:
    name, program, flag, code = args[1:]
    if state['containers'][name]['State']['Status'] != 'running':
        sys.exit(1)
    if (name, program, flag) == ('app-web', 'node', '-e') and "fetch('http://127.0.0.1:3000/login')" in code:
        sys.exit(state['web_exit'])
    if (name, program, flag) != ('app-api', 'python', '-c'):
        sys.exit(2)
    def urlopen(url, timeout):
        assert url == 'http://127.0.0.1:8000/health' and timeout < 15
        return type('Response', (), {'status': state['api_status']})
    # A stub module keeps this fast and can never reach a network.
    request = type(sys)('urllib.request')
    request.urlopen = urlopen
    sys.modules.update({'urllib': type(sys)('urllib'), 'urllib.request': request})
    sys.modules['urllib'].request = request
    exec(compile(code, 'api-health', 'exec'), {})
else:
    sys.exit(2)
"""


class WorkerProbeTests(unittest.TestCase):
    """Run the exact program collect() sends, without SSH or a Docker engine."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        docker = self.root/'docker'
        docker.write_text(f'#!{sys.executable} -IS\n{FAKE_DOCKER}')
        docker.chmod(0o700)
        self.symphony = self.root/'symphony.json'
        self.reset()

    def reset(self):
        self.symphony.write_text('{"status": "stopped"}')
        images = {name: 'sha256:' + digit * 64 for name, digit in [('db', '1'), ('api', '2'), ('web', '3')]}
        # The phone frontend runs the web image and, like api and web, has no healthcheck.
        self.config = {
            # Like ssh, sh -c receives the remote command as one final argument.
            'worker_ssh': ['env', f'PATH={self.root}:{Path(sys.executable).parent}:/usr/bin:/bin', 'sh', '-c'],
            'minimum_free_bytes': 1,
            'worker': {
                'engine': 'synthetic-engine', 'images': images,
                'containers': {name: 'app-' + name for name in ('db', 'api', 'web', 'phone')},
                'expected_restart_policy': 'unless-stopped',
                'capacity_path': str(self.root), 'symphony_state': str(self.symphony),
            },
        }
        self.state = {'engine': 'synthetic-engine', 'fail': None, 'api_status': 200, 'web_exit': 0, 'containers': {
            'app-' + name: {
                'Image': images['web' if name == 'phone' else name],
                'State': {'Status': 'running', 'Running': True, 'Paused': False, 'Restarting': False},
                'HostConfig': {'PortBindings': {}, 'RestartPolicy': {'Name': 'unless-stopped', 'MaximumRetryCount': 0}},
            } for name in ('db', 'api', 'web', 'phone')}}
        self.state['containers']['app-db']['State']['Health'] = {'Status': 'healthy', 'FailingStreak': 0}

    def states(self):
        (self.root/'docker.json').write_text(json.dumps(self.state))
        checks = ops.collect(self.config)['checks']
        self.assertEqual([c['id'] for c in checks], ['app-services', 'worker-capacity', 'symphony'])
        return [c['state'] for c in checks]

    def test_sent_program_and_nested_api_program_compile(self):
        with patch.object(ops.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, b'{}')) as run:
            ops.collect(self.config)
        self.assertEqual(run.call_args.args[0][-1], 'python3 -')
        tree = ast.parse(run.call_args.kwargs['input'].decode())
        compile(tree, 'worker-probe', 'exec')
        nested = [node.elts[-1].value for node in ast.walk(tree) if isinstance(node, ast.List)
                  and any(isinstance(item, ast.Constant) and item.value == '-c' for item in node.elts)]
        self.assertEqual(len(nested), 1)
        compile(nested[0], 'api-health', 'exec')

    def test_healthy_worker_is_ok(self):
        self.assertEqual(self.states(), ['ok', 'ok', 'ok'])

    def test_service_faults_need_action(self):
        def container(name, section, **values):
            item = self.state['containers']['app-' + name]
            (item[section] if section else item).update(values)
        stopped = {'Status': 'exited', 'Running': False}
        # Docker keeps Running true while a container is crash-looping or paused.
        restarting = {'Status': 'restarting', 'Running': True, 'Restarting': True}
        paused = {'Status': 'paused', 'Running': True, 'Paused': True}
        faults = {
            'api unhealthy': lambda: self.state.update(api_status=503),
            'web unhealthy': lambda: self.state.update(web_exit=1),
            'exec refused': lambda: self.state.update(fail='exec'),
            'db unhealthy': lambda: container('db', 'State', Health={'Status': 'unhealthy'}),
            'db without healthcheck': lambda: self.state['containers']['app-db']['State'].pop('Health'),
            'phone restarting': lambda: container('phone', 'State', **restarting),
            'phone paused': lambda: container('phone', 'State', **paused),
        }
        for name in ('db', 'api', 'web', 'phone'):
            faults.update({
                name + ' stopped': lambda name=name: container(name, 'State', **stopped),
                name + ' wrong image': lambda name=name: container(name, None, Image='sha256:' + '9' * 64),
                name + ' published port': lambda name=name: container(name, 'HostConfig', PortBindings={'80/tcp': [{'HostIp': '', 'HostPort': '80'}]}),
                name + ' wrong restart policy': lambda name=name: container(name, 'HostConfig', RestartPolicy={'Name': 'no'}),
            })
        for label, fault in faults.items():
            with self.subTest(label):
                self.reset()
                fault()
                self.assertEqual(self.states(), ['action', 'ok', 'ok'])

    def test_low_disk_and_active_symphony_need_action(self):
        self.config['minimum_free_bytes'] = 2 ** 63
        self.assertEqual(self.states(), ['ok', 'action', 'ok'])
        self.reset()
        self.symphony.write_text('{"status": "running"}')
        self.assertEqual(self.states(), ['ok', 'ok', 'action'])

    def test_unreadable_worker_is_unknown(self):
        faults = {
            'wrong engine': lambda: self.state.update(engine='other-engine'),
            'engine unavailable': lambda: self.state.update(fail='info'),
            'inspect failed': lambda: self.state.update(fail='inspect'),
            'container missing': lambda: self.state['containers'].pop('app-phone'),
            'symphony state missing': self.symphony.unlink,
            'no containers configured': lambda: self.config['worker']['containers'].clear(),
        }
        for name in ('db', 'api', 'web'):
            faults[name + ' not configured'] = lambda name=name: self.config['worker']['containers'].pop(name)
        for value in ([], '', False, 0, [{'HostPort': '80'}]):
            faults[f'PortBindings {value!r}'] = lambda value=value: self.state['containers']['app-phone']['HostConfig'].update(PortBindings=value)
        for label, fault in faults.items():
            with self.subTest(label):
                self.reset()
                fault()
                self.assertEqual(self.states(), ['unknown'] * 3)


    def test_phone_is_optional_and_null_port_bindings_are_private(self):
        del self.config['worker']['containers']['phone']
        self.state['containers']['app-web']['HostConfig']['PortBindings'] = None
        self.assertEqual(self.states(), ['ok', 'ok', 'ok'])

    def injected(self, stdout):
        with patch.object(ops.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, stdout)):
            checks = ops.collect(self.config)['checks']
        self.assertEqual([c['id'] for c in checks], ['app-services', 'worker-capacity', 'symphony'])
        return [c['state'] for c in checks]

    def test_malformed_probe_result_is_unknown(self):
        def payload():
            return {'api_health': True, 'web_health': True, 'symphony_stopped': True, 'free_bytes': 5, 'services': [
                {'service': name, 'running': True, 'image_matches': True, 'private': True, 'healthy': True,
                 'restart_policy': 'unless-stopped'} for name in ('db', 'api', 'web', 'phone')]}
        good = json.dumps(payload()).encode()
        self.assertEqual(self.injected(good), ['ok', 'ok', 'ok'])
        faults = {
            'duplicate replaces phone': lambda p: p['services'].__setitem__(3, p['services'][2]),
            'duplicate service': lambda p: p['services'].append(p['services'][0]),
            'extra service': lambda p: p['services'].append({**p['services'][0], 'service': 'other'}),
            'renamed service': lambda p: p['services'][3].update(service='other'),
            'missing service': lambda p: p['services'].pop(),
            'null services': lambda p: p.update(services=None),
            'null restart policy': lambda p: p['services'][0].update(restart_policy=None),
        }
        for key in ('api_health', 'web_health', 'symphony_stopped'):
            for value in ('true', 'false', 1, None):
                faults[f'{key} {value!r}'] = lambda p, key=key, value=value: p.update({key: value})
        for key in ('running', 'image_matches', 'private', 'healthy'):
            for value in ('true', 'false', 1, None):
                faults[f'{key} {value!r}'] = lambda p, key=key, value=value: p['services'][1].update({key: value})
        for value in (True, -1, 5.0, '5', None):
            faults[f'free_bytes {value!r}'] = lambda p, value=value: p.update(free_bytes=value)
        for key in payload():
            faults[key + ' absent'] = lambda p, key=key: p.pop(key)
        for key in payload()['services'][0]:
            faults[f'service {key} absent'] = lambda p, key=key: p['services'][1].pop(key)
        # Without a configured policy, a bad restart_policy must still be rejected.
        del self.config['worker']['expected_restart_policy']
        for label, fault in faults.items():
            with self.subTest(label):
                value = payload()
                fault(value)
                self.assertEqual(self.injected(json.dumps(value).encode()), ['unknown'] * 3)
        for stdout in (b'', good[:-1], good[:40], b'[]', b'null', good + good):
            with self.subTest(stdout=stdout[:45]):
                self.assertEqual(self.injected(stdout), ['unknown'] * 3)
        with self.subTest('free_bytes too large to format'):
            self.assertEqual(self.injected(json.dumps({**payload(), 'free_bytes': 10 ** 400}).encode()), ['unknown'] * 3)
        with self.subTest('deeply nested JSON'):
            self.assertEqual(self.injected(b'[' * 200000), ['unknown'] * 3)


class WorkerVmTests(unittest.TestCase):
    """Synthetic `docker inspect` output only; the patched run() never starts Docker."""

    def setUp(self):
        self.ports = {'22/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '2222'}]}
        self.config = {'nas_vm': {'container': 'synthetic-vm', 'image': 'sha256:' + '1' * 64, 'port_bindings': self.ports}}

    def item(self):
        return {
            'Image': 'sha256:' + '1' * 64,
            'State': {'Status': 'running', 'Running': True, 'Paused': False, 'Restarting': False},
            'HostConfig': {'PortBindings': json.loads(json.dumps(self.ports)),
                           'RestartPolicy': {'Name': 'unless-stopped', 'MaximumRetryCount': 0}},
        }

    def state(self, stdout=b'', **run):
        run = run or {'return_value': subprocess.CompletedProcess([], 0, stdout)}
        with patch.object(ops.subprocess, 'run', **run) as docker:
            checks = ops.collect(self.config)['checks']
        self.assertEqual([call.args[0] for call in docker.call_args_list], [['docker', 'inspect', 'synthetic-vm']])
        self.assertEqual([(c['id'], c['label']) for c in checks], [('worker-vm', 'Isolated worker VM')])
        return checks[0]['state']

    def changed(self, fault):
        item = self.item()
        fault(item)
        return self.state(json.dumps([item]).encode())

    def test_running_vm_with_expected_configuration_is_ok(self):
        self.assertEqual(self.changed(lambda i: None), 'ok')
        # Docker reports no published ports as {} or null; the config must say the same.
        for ports in ({}, None):
            with self.subTest(ports=ports):
                self.ports = self.config['nas_vm']['port_bindings'] = ports
                self.assertEqual(self.changed(lambda i: None), 'ok')

    def test_every_other_docker_state_needs_action(self):
        # Docker keeps Running true while a container is paused or crash-looping.
        for status, running, paused, restarting in [
                ('paused', True, True, False), ('restarting', True, False, True),
                ('exited', False, False, False), ('created', False, False, False),
                ('removing', False, False, False), ('dead', False, False, False)]:
            with self.subTest(status):
                self.assertEqual(self.changed(lambda i: i['State'].update(
                    Status=status, Running=running, Paused=paused, Restarting=restarting)), 'action')

    def test_changed_configuration_needs_action(self):
        faults = {
            'image': lambda i: i.update(Image='sha256:' + '9' * 64),
            'always policy': lambda i: i['HostConfig']['RestartPolicy'].update(Name='always'),
            'no policy': lambda i: i['HostConfig']['RestartPolicy'].update(Name='no'),
            'public port': lambda i: i['HostConfig']['PortBindings']['22/tcp'][0].update(HostIp='0.0.0.0'),
            'extra port': lambda i: i['HostConfig']['PortBindings'].update({'80/tcp': [{'HostIp': '', 'HostPort': '80'}]}),
            'no ports': lambda i: i['HostConfig'].update(PortBindings={}),
            'null ports': lambda i: i['HostConfig'].update(PortBindings=None),
        }
        for label, fault in faults.items():
            with self.subTest(label):
                self.assertEqual(self.changed(fault), 'action')

    def test_docker_failure_is_unknown(self):
        for error in (FileNotFoundError('docker'), PermissionError('docker'),
                      subprocess.CalledProcessError(1, 'docker'), subprocess.TimeoutExpired('docker', 15)):
            with self.subTest(type(error).__name__):
                self.assertEqual(self.state(side_effect=error), 'unknown')

    def test_malformed_docker_output_is_unknown(self):
        good = json.dumps([self.item()]).encode()
        for stdout in (b'', b'[]', b'null', b'{}', b'1', b'"text"', b'[null]', b'[1]', b'["text"]', b'[[]]', b'[{}]',
                       good[:-1], good + good, b'\xff', json.dumps(self.item()).encode(),
                       json.dumps([self.item(), self.item()]).encode()):
            with self.subTest(stdout=stdout[:40], size=len(stdout)):
                self.assertEqual(self.state(stdout), 'unknown')
        with self.subTest('deeply nested JSON'):
            self.assertEqual(self.state(b'[' * 200000), 'unknown')
        paths = [('Image',), ('State',), ('State', 'Status'), ('HostConfig',), ('HostConfig', 'PortBindings'),
                 ('HostConfig', 'RestartPolicy'), ('HostConfig', 'RestartPolicy', 'Name')]

        def parent(item, path):
            for key in path[:-1]:
                item = item[key]
            return item
        for path in paths:
            with self.subTest('.'.join(path) + ' absent'):
                self.assertEqual(self.changed(lambda i: parent(i, path).pop(path[-1])), 'unknown')
            for value in (None, True, 1, [], 'text', {}):
                # These are valid Docker values, covered as matches or mismatches above.
                if path[-1] == 'PortBindings' and value in (None, {}) or path[-1] in ('Image', 'Name') and value == 'text':
                    continue
                with self.subTest('.'.join(path), value=value):
                    self.assertEqual(self.changed(lambda i: parent(i, path).update({path[-1]: value})), 'unknown')
        for status in ('', 'Running', 'running '):
            with self.subTest(status=status):
                self.assertEqual(self.changed(lambda i: i['State'].update(Status=status)), 'unknown')

    def test_malformed_field_is_not_hidden_by_a_stopped_vm(self):
        def fault(item):
            item['State'].update(Status='exited', Running=False)
            del item['Image']
        self.assertEqual(self.changed(fault), 'unknown')


if __name__ == '__main__':
    unittest.main()
