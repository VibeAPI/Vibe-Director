"""Separate local storyboard snapshots. The handover package is never a write target."""
import base64
from contextlib import closing
from datetime import datetime, timezone
from functools import lru_cache
from hashlib import sha256
import json
import os
from pathlib import Path
import secrets
import sqlite3
import subprocess
import sys
import tempfile
from threading import BoundedSemaphore

HERE=Path(__file__).resolve().parent
# Local data and project-specific Python renderers are deliberately outside the repo.
SOURCE=Path(os.environ.get('VIBE_PROJECT',HERE/'project')).expanduser().resolve()
MOVIE=SOURCE/'movie.mp4'
MANIFEST=SOURCE/'storyboard.json'
if not MANIFEST.is_file():
    raise SystemExit('Set VIBE_PROJECT to your storyboard directory. See companion/README.md.')
MODEL=json.loads(MANIFEST.read_text())
BASE=MODEL['base']
SHOTS={s['uid']:s for s in MODEL['shots']}
FFMPEG=Path(os.environ.get('VIBE_FFMPEG','/opt/homebrew/bin/ffmpeg'))
LIMIT=BoundedSemaphore(2)
FIELDS={'title':48,'action':400,'sound':240,'words':90,'who':16,'date':36,'kind':16}


def entry(key):
    if not isinstance(key,str) or key not in SHOTS:
        raise ValueError('镜头不属于当前故事板')
    return SHOTS[key]


def validate(s,patch):
    if not isinstance(patch,dict):
        raise ValueError('无效的节点变更')
    allowed={n['id']:n['kind'] for n in s['nodes']}
    for name in ('title','action','sound','who','words'):
        allowed.setdefault(name,'metadata')
    for key,value in patch.items():
        if key not in allowed:
            raise ValueError('未知节点，请重新打开审片台')
        if value is None:
            if key=='title':raise ValueError('镜头名不能为空')
            continue
        if allowed[key]=='asset' or not isinstance(value,str) or not value.strip() or len(value)>FIELDS.get(key,64) or any(c in value for c in '\r\n|\0'):
            raise ValueError('请检查文字长度，不能包含换行或竖线；用删除按钮移除节点')
    return patch


def checked(path,sha):
    if not path.is_file() or not path.resolve().is_relative_to(SOURCE):
        raise ValueError('找不到故事板素材，请核对项目目录')
    data=path.read_bytes()
    if sha256(data).hexdigest()!=sha:
        raise ValueError('源文件与本次导入的版本 不同，已停止混用，请重新建立基线')
    return data


def raw(s):
    return checked(SOURCE/f"boards/{s['no']:02}.jpg",s['imageHash'])


def visual(s,patch):
    ids={n['id'] for n in s['nodes']}
    return {k:v for k,v in patch.items() if k in ids}


@lru_cache(maxsize=40)
def draw(uid,encoded):
    shot=entry(uid);patch=json.loads(encoded)
    if not patch:
        return dict(image=base64.b64encode(raw(shot)).decode(),nodes=shot['nodes'])
    renderer=os.environ.get('VIBE_RENDERER')
    if not renderer:raise ValueError('未指定本地绘图适配器 VIBE_RENDERER')
    python=sys.executable
    payload=json.dumps({'shot':shot,'patch':patch},ensure_ascii=False).encode()
    with LIMIT:
        result=subprocess.run([str(python),'-B','-I',str(HERE/'story/draw.py')],input=payload,
            env={'VIBE_RENDERER':renderer,'HZ_V6_ASSETS':os.environ.get('VIBE_ASSETS',str(SOURCE)),'PATH':'/usr/bin:/bin','HOME':str(Path.home()),'LC_ALL':'en_US.UTF-8'},
            stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=22)
    if result.returncode:raise ValueError('重绘失败，请检查 本地素材与 Python 绘图环境')
    obj=json.loads(result.stdout)
    if 'error' in obj:raise ValueError(obj['error'])
    if [n['id'] for n in obj['nodes']]!=[n['id'] for n in shot['nodes']]:
        raise ValueError('渲染结构已变化，请重新导入')
    return obj


def preview(s,patch):
    return draw(s['uid'],json.dumps(visual(s,patch),sort_keys=True))


def clip(s,patch):
    if not FFMPEG.exists():raise ValueError('需要本机 FFmpeg')
    data=base64.b64decode(preview(s,patch)['image'])
    checked(MOVIE,MODEL['movieHash'])
    with LIMIT,tempfile.TemporaryDirectory(prefix='director-') as d:
        frame=Path(d)/'still.jpg';frame.write_bytes(data);out=Path(d)/'clip.mp4'
        cmd=[str(FFMPEG),'-v','error','-nostdin','-loop','1','-framerate','30','-i',str(frame),
             '-ss',str(s['start']/30),'-i',str(MOVIE),'-map','0:v:0','-map','1:a:0','-t',str(s['length']),
             '-c:v','libx264','-threads','3','-preset','veryfast','-pix_fmt','yuv420p','-crf','16',
             '-c:a','aac','-movflags','+faststart',str(out)]
        if subprocess.run(cmd,timeout=45,stderr=subprocess.DEVNULL).returncode:
            raise ValueError('单镜导出失败，请检查本地 FFmpeg 和原片音轨')
        return out.read_bytes()


def database(home):
    db=sqlite3.connect(home/'storyboard.sqlite3',timeout=5)
    db.row_factory=sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    db.executescript('''
        CREATE TABLE IF NOT EXISTS edition(base TEXT PRIMARY KEY, manifest TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS board_revision(
          id TEXT PRIMARY KEY, base TEXT NOT NULL REFERENCES edition(base),
          seq INTEGER NOT NULL, parent TEXT REFERENCES board_revision(id),
          created TEXT NOT NULL, changes TEXT NOT NULL, UNIQUE(base,seq));
        CREATE TRIGGER IF NOT EXISTS no_rewrite BEFORE UPDATE ON board_revision
          BEGIN SELECT RAISE(ABORT, '只读历史'); END;
        CREATE TRIGGER IF NOT EXISTS no_delete BEFORE DELETE ON board_revision
          BEGIN SELECT RAISE(ABORT, '只读历史'); END;
    ''')
    if not db.execute('SELECT 1 FROM edition WHERE base=?',(BASE,)).fetchone():
        with db:
            db.execute('INSERT OR IGNORE INTO edition VALUES(?,?)',(BASE,json.dumps(MODEL,ensure_ascii=False)))
            db.execute('INSERT OR IGNORE INTO board_revision VALUES(?,?,0,NULL,?,?)',
                       (secrets.token_hex(16),BASE,datetime.now(timezone.utc).isoformat(),'{}'))
    return db


def history(db):
    return [dict(r) for r in db.execute('SELECT id,seq,created,parent FROM board_revision WHERE base=? ORDER BY seq DESC',(BASE,))]


def revision(db,rid):
    if not isinstance(rid,str):raise ValueError('缺少版本号')
    row=db.execute('SELECT * FROM board_revision WHERE base=? AND id=?',(BASE,rid)).fetchone()
    if not row:raise ValueError('找不到该故事板版本')
    return json.loads(row['changes'])


def save(db,p):
    patches=p.get('changes')
    if not isinstance(patches,dict) or len(patches)>len(SHOTS):raise ValueError('变更清单错误')
    for uid,patch in patches.items():
        s=entry(uid);validate(s,patch)
        if not patch:raise ValueError('空变更')
        preview(s,patch)
    with db:
        db.execute('BEGIN IMMEDIATE')
        head=history(db)[0]
        if p.get('parent')!=head['id']:raise ValueError('另一窗口已提交新版，请先导出你的变更，再刷新核对')
        if revision(db,head['id'])==patches:raise ValueError('没有变化')
        db.execute('INSERT INTO board_revision VALUES(?,?,?,?,?,?)',
             (secrets.token_hex(16),BASE,head['seq']+1,head['id'],datetime.now(timezone.utc).isoformat(),json.dumps(patches,ensure_ascii=False)))
        return history(db)


def request(home,p):
    op=p.get('action')
    if op=='movie':return checked(MOVIE,MODEL['movieHash']),'video/mp4'
    if op in ('image','preview','clip'):
        s=entry(p.get('shot'))
        if op=='image':return raw(s),'image/jpeg'
        patch=validate(s,p.get('patch'))
        if op=='clip':return clip(s,patch),'video/mp4'
        return preview(s,patch),'application/json'
    with closing(database(home)) as db:
        if op=='init':
            log=history(db)
            return dict(model=MODEL,history=log,changes=revision(db,log[0]['id'])),'application/json'
        if op=='save':return save(db,p),'application/json'
        if op=='read':return revision(db,p.get('revision')),'application/json'
    raise ValueError('未知故事板操作')


def inspect_shot(home,rid,no):
    if type(no)!=int or not 1<=no<=len(SHOTS):raise ValueError('镜号超出范围')
    s=MODEL['shots'][no-1]
    with closing(database(home)) as db:
        patch=revision(db,rid).get(s['uid'],{})
    fields={k:patch.get(k,s[k]) for k in ('no','chapter','title','date','who','words','action','sound','start','end')}
    return dict(revision=rid,shot=fields,overrides=patch,objects=[dict(id=n['id'],kind=n['kind'],value=patch.get(n['id'],n['original'])) for n in s['nodes']])
