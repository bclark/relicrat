"""Local trust-boundary checks; integration lives in test-operator-backup.py."""
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('backup', Path(__file__).with_name('backup.py'))
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)


class BackupTests(unittest.TestCase):
    def test_main_engine_guard(self):
        for operation in ('create', 'restore'):
            for option, actual, accepted in (
                (None, 'relicrat-worker\n', True),
                ('replacement-test', 'replacement-test\n', True),
                (None, 'wrong-host\n', False),
                ('replacement-test', 'wrong-host\n', False),
                ('', 'replacement-test\n', False),
                ('', '', False),
                (None, '', False),
                ('replacement-test', '\n', False),
                ('replacement-test', backup.subprocess.CalledProcessError(1, 'docker'), False),
                ('replacement-test', OSError('docker unavailable'), False),
            ):
                with self.subTest(operation=operation, option=option, actual=actual), tempfile.TemporaryDirectory() as folder:
                    root = Path(folder)
                    argv = ['backup.py', operation]
                    if option is not None:
                        argv += ['--engine', option]
                    if operation == 'create':
                        argv += ['--compose', str(root / 'compose.yaml'), '--project', 'synthetic',
                                 '--offline-confirmed', str(root / 'backup')]
                    else:
                        argv += [str(root / 'backup'), str(root / 'restored')]
                    with patch.object(backup.sys, 'argv', argv), \
                         patch.object(backup.subprocess, 'check_output') as docker, \
                         patch.object(backup, 'restore') as restore, \
                         patch.object(backup, 'backup') as capture, \
                         patch.object(backup, 'run') as run, \
                         patch.object(backup.os, 'umask'), \
                         patch.object(backup.signal, 'signal'):
                        if isinstance(actual, Exception):
                            docker.side_effect = actual
                        else:
                            docker.return_value = actual
                        if accepted:
                            backup.main()
                            called = capture if operation == 'create' else restore
                            called.assert_called_once()
                            self.assertEqual(called.call_args.args[0].engine, option or 'relicrat-worker')
                        else:
                            with self.assertRaises((RuntimeError, backup.subprocess.CalledProcessError, OSError)):
                                backup.main()
                            restore.assert_not_called()
                            capture.assert_not_called()
                        self.assertEqual(list(root.iterdir()), [])
                        run.assert_not_called()
                        if docker.called:
                            docker.assert_called_once_with(
                                ['docker', '--host', 'unix:///var/run/docker.sock', 'info', '--format', '{{.Name}}'],
                                text=True)

    def bundle(self, root):
        for name in backup.FILES:
            (root / name).write_bytes(b'synthetic')
        data = {'format': 1, 'api_image': 'sha256:' + '1' * 64, 'db_image': 'sha256:' + '2' * 64,
                'files': {name: backup.digest(root / name) for name in backup.FILES}}
        (root / 'manifest.json').write_text(json.dumps(data))
        return data

    def test_capture_lock_rejects_competing_backup_and_releases_on_error(self):
        with tempfile.TemporaryDirectory() as folder:
            key = Path(folder).name
            try:
                with self.assertRaisesRegex(RuntimeError, 'simulated'):
                    with backup.capture_lock(key):
                        with self.assertRaisesRegex(RuntimeError, 'Another backup'):
                            with backup.capture_lock(key):
                                self.fail('Concurrent capture acquired lock')
                        raise RuntimeError('simulated interruption')
                with backup.capture_lock(key):
                    pass
            finally:
                (Path(tempfile.gettempdir()) / f'relicrat-backup-{key}.lock').unlink()

    def test_complete_bundle_and_each_damaged_member(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            self.bundle(root)
            backup.validate_bundle(root)
            for name in backup.FILES:
                with self.subTest(name=name):
                    (root / name).write_bytes(b'corrupt')
                    with self.assertRaisesRegex(RuntimeError, 'Checksum mismatch'):
                        backup.validate_bundle(root)
                    (root / name).write_bytes(b'synthetic')

    def test_incomplete_missing_extra_symlink_and_bad_image(self):
        for kind in ('incomplete', 'missing', 'extra', 'symlink', 'image'):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as folder:
                root = Path(folder)
                data = self.bundle(root)
                if kind == 'incomplete':
                    (root / 'INCOMPLETE').touch()
                elif kind == 'missing':
                    (root / 'media.tar').unlink()
                elif kind == 'extra':
                    (root / 'extra').touch()
                elif kind == 'symlink':
                    (root / 'media.tar').unlink()
                    (root / 'media.tar').symlink_to(root / 'database.dump')
                else:
                    data['api_image'] = 'arbitrary:latest'
                    (root / 'manifest.json').write_text(json.dumps(data))
                with self.assertRaises(RuntimeError):
                    backup.validate_bundle(root)

    def test_archive_rejects_links_traversal_devices_and_duplicates(self):
        for kind in ('traversal', 'absolute', 'symlink', 'hardlink', 'device', 'duplicate'):
            with self.subTest(kind=kind), io.BytesIO() as stream:
                with tarfile.open(fileobj=stream, mode='w') as archive:
                    info = tarfile.TarInfo({'traversal': '../escape', 'absolute': '/escape'}.get(kind, 'photo.png'))
                    info.type = {'symlink': tarfile.SYMTYPE, 'hardlink': tarfile.LNKTYPE,
                                 'device': tarfile.CHRTYPE}.get(kind, tarfile.REGTYPE)
                    info.linkname = 'elsewhere'
                    archive.addfile(info)
                    if kind == 'duplicate':
                        archive.addfile(info)
                stream.seek(0)
                with tarfile.open(fileobj=stream) as archive:
                    with self.assertRaisesRegex(RuntimeError, 'Unsafe media'):
                        backup.check_members(archive)

    def test_archive_accepts_regular_nested_file_and_directory(self):
        with io.BytesIO() as stream:
            with tarfile.open(fileobj=stream, mode='w') as archive:
                directory = tarfile.TarInfo('ab')
                directory.type = tarfile.DIRTYPE
                archive.addfile(directory)
                archive.addfile(tarfile.TarInfo('ab/photo.png'))
            stream.seek(0)
            with tarfile.open(fileobj=stream) as archive:
                backup.check_members(archive)

    def test_media_rejects_links_and_hashes_exact_bytes(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'photo.png').write_bytes(b'exact photo')
            self.assertEqual(backup.media_files(root)['photo.png']['size'], 11)
            (root / 'link').symlink_to(root / 'photo.png')
            with self.assertRaisesRegex(RuntimeError, 'links'):
                backup.media_files(root)


if __name__ == '__main__':
    unittest.main()
