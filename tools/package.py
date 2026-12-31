"""Build a reproducible, allowlisted CodexHost release with identical sidecar artwork."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED, ZIP_STORED
import json
import os

root = Path(__file__).resolve().parents[1]
m = json.loads((root / 'manifest.json').read_text())
version = 'v' + m['version']
if os.environ.get('GITHUB_REF_TYPE') == 'tag' and os.environ.get('GITHUB_REF_NAME') != version:
    raise SystemExit('Tag must match manifest version')
if m['id'] != 'vibe-director' or not m.get('author') or m['manifestVersion'] != 2:
    raise SystemExit('Invalid manifest')
for field in ('name', 'description', 'details'):
    if not all(m[field][language].strip() for language in ('en','zh-CN')):
        raise SystemExit('Missing translation: ' + field)
files = ['manifest.json','LICENSE','source.mjs','review.mjs','backend.mjs',m['page']['entry'],m['page']['style'],m['icon'],*m['screenshots']]
if set(files) != {'manifest.json','LICENSE','source.mjs','review.mjs','backend.mjs','page.mjs','page.css','assets/icon.png','assets/preview.jpg','assets/review.jpg'}:
    raise SystemExit('Review the release file allowlist')
files += ['story.mjs', 'setup.mjs', 'director.mjs', 'workflow.mjs', 'skills/vibe-video-delivery/SKILL.md', 'skills/vibe-video-delivery/agents/openai.yaml']
out = root / 'dist'
out.mkdir(exist_ok=True)
archive = out / f'vibe-director-{version}.zip'
story_files = ['story-continuity/' + rel for rel in (
    'SKILL.md', 'agents/openai.yaml', 'references/setup-payoff.md',
    'references/braided-time.md', 'references/shot-evidence.md')]

def add(z, name, data, method=ZIP_DEFLATED):
    item = ZipInfo(name, (2026,1,1,0,0,0))
    item.create_system = 3
    item.external_attr = 0o100644 << 16
    z.writestr(item, data, compress_type=method, compresslevel=9)

# Generate both the downloadable ZIP and the installable files from the same allowlist.
story = out / 'story-continuity.zip'
with ZipFile(story, 'w') as z:
    for name in story_files:
        src = root / 'skills' / name
        if src.is_symlink() or not src.resolve().is_relative_to(root):
            raise SystemExit('Invalid path: ' + name)
        add(z, name, src.read_bytes(), ZIP_STORED)

with ZipFile(archive, 'w') as z:
    for name in files:
        src = root / name
        if src.is_symlink() or not src.resolve().is_relative_to(root):
            raise SystemExit('Invalid path: ' + name)
        data = src.read_bytes()
        if name.startswith('assets/'):
            limit, magic = (128*1024,b'\x89PNG\r\n\x1a\n') if name == m['icon'] else (512*1024,b'\xff\xd8\xff')
            if len(data)>limit or not data.startswith(magic):
                raise SystemExit('Invalid image: '+name)
            (out / src.name).write_bytes(data)
        add(z, name, data)
    with ZipFile(story) as nested:
        for name in story_files:
            add(z, 'skills/' + name, nested.read(name))
with ZipFile(archive) as z:
    if z.testzip() or any(z.read(name)!=(out/Path(name).name).read_bytes() for name in files if name.startswith('assets/')):
        raise SystemExit('Package verification failed')
checksums = ''.join(f'{sha256(p.read_bytes()).hexdigest()}  {p.name}\n' for p in (archive, out/'icon.png', out/'preview.jpg', out/'review.jpg'))
(out/'SHA256SUMS.txt').write_text(checksums)
print(checksums)
