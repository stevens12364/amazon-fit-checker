"""Build a deterministic Edge upload ZIP without tests, local state or store assets."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from hashlib import sha256
import json
import re

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / 'extension'
FILES = 'LICENSE manifest.json background.js content.js content.css i18n.js options.html options.js page-identity.js page-renderer.js popup.html popup.js privacy.html result-utils.js styles.css usage-utils.js _locales/en/messages.json _locales/zh_CN/messages.json icons/icon-16.png icons/icon-32.png icons/icon-48.png icons/icon-128.png'.split()
SECRET = re.compile(rb'(?i)(?:AQ[.\-][a-z0-9_\-]{30,}|AIza[\w-]{28,}|gh[pousr]_[a-z0-9]{25,}|github_pat_[\w-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|[A-Z]:[\\/](?:Users|CodexData)[\\/])')

def build():
    manifest = json.loads((EXT / 'manifest.json').read_text('utf-8'))
    version = manifest['version']
    if not re.fullmatch(r'\d+(?:\.\d+){1,3}', version):
        raise ValueError('Invalid version')
    payload = {}
    for name in sorted(FILES):
        path = EXT / name
        if path.is_symlink() or not path.resolve().is_relative_to(EXT.resolve()):
            raise ValueError(name)
        data = path.read_bytes()
        if SECRET.search(data):
            raise ValueError('Potential credential or local path in ' + name)
        if name.endswith('.json'):
            json.loads(data)
        payload[name] = data
    output = ROOT / 'dist' / f'amazon-fit-checker-{version}.zip'
    output.parent.mkdir(exist_ok=True)
    with ZipFile(output, 'w') as archive:
        for name, data in payload.items():
            info = ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(output) as archive:
        if archive.testzip() or archive.namelist() != list(payload) or any(archive.read(n) != b for n,b in payload.items()):
            raise ValueError('Archive verification failed')
    print(output.name, len(payload), 'files, SHA-256:', sha256(output.read_bytes()).hexdigest())

if __name__ == '__main__':
    build()
