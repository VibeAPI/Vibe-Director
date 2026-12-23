"""Build a self-contained Vibe Director review package from production sources."""
import argparse, base64, json, re, subprocess, sys
from fractions import Fraction
from pathlib import Path


def check(ok, why):
    if not ok:
        raise ValueError(why)


def local(root, rel):
    check(isinstance(rel, str) and rel and not re.search(r'^(?:[/\\]|\w+:)|(?:^|[/\\])\.\.(?:[/\\]|$)',rel), f'非项目相对路径：{rel}')
    p=(root / rel).resolve()
    check(p.is_relative_to(root) and p.is_file(), f'非项目文件或不存在：{rel}')
    return p


def pack(doc, root):
    def words(v): return isinstance(v,str) and bool(v.strip())
    check(isinstance(doc,dict) and doc.get('format')=='vibe/1' and all(words(doc.get(k)) for k in ('project','version','title')), '需要 vibe/1、project、version、title')
    check(doc.get('fps') in (24,25,30,50,60) and type(doc.get('frames')) is int and 0<doc['frames']<2**53, '检查 fps 和 frames')
    shots=doc.get('shots');check(isinstance(shots,list) and 1<=len(shots)<=10000,'需要 1–10000 镜')
    out={k:doc[k] for k in ('format','project','version','title','fps','frames')};out['shots']=[]
    lines={};ids=set();cursor=0
    for i,s in enumerate(shots,1):
        tag=f'第 {i} 镜：'
        check(isinstance(s,dict) and all(words(s.get(k)) for k in ('id','chapter','title','action')) and s['id'] not in ids,tag+'检查 ID 唯一性、章节、镜名、动作')
        ids.add(s['id'])
        check(all(type(s.get(k)) is int for k in ('start','end')) and s['start']==cursor<=s['end']<doc['frames'], tag+f'应从第 {cursor} 帧开始且含尾帧')
        cursor=s['end']+1
        row={k:s[k] for k in ('id','chapter','title','action','start','end')}
        for k in ('speaker','dialogue','sound'):
            row[k]=s.get(k,'');check(isinstance(row[k],str),tag+k+' 需要字符串')
        refs=s.get('sources');check(isinstance(refs,list) and refs,tag+'缺少源文件')
        row['sources']=[]
        for ref in refs:
            check(isinstance(ref,dict),tag+'检查 sources')
            file=ref.get('file');p=local(root,file);n=ref.get('line')
            if p not in lines:lines[p]=p.read_text(encoding='utf-8-sig').splitlines()
            check(type(n) is int and 1<=n<=len(lines[p]),tag+f'{file}:{n} 行号不存在')
            row['sources'].append(dict(file=file,line=n,excerpt=lines[p][n-1][:600]))
        if 'previewFile' in s:
            b=local(root,s['previewFile']).read_bytes()
            fmt='jpeg' if b.startswith(b'\xff\xd8\xff') else 'png' if b.startswith(b'\x89PNG\r\n\x1a\n') else 'webp' if b.startswith(b'RIFF') and b[8:12]==b'WEBP' else None
            check(fmt,tag+'仅支持 JPEG、PNG、WebP')
            row['preview']=f'data:image/{fmt};base64,'+base64.b64encode(b).decode('ascii')
        elif 'preview' in s:
            check(isinstance(s['preview'],str) and re.fullmatch(r'data:image/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*',s['preview']),tag+'预览无效');row['preview']=s['preview']
        out['shots'].append(row)
    check(cursor==doc['frames'],'末镜与总帧数不符')
    return out


def verify(doc,video):
    result=subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-count_frames','-show_entries','stream=nb_read_frames,avg_frame_rate,r_frame_rate,duration','-of','json',str(video.resolve())])
    s=json.loads(result)['streams'][0]
    check(Fraction(s['avg_frame_rate'])==Fraction(s['r_frame_rate'])==doc['fps'],'视频帧率不匹配')
    check(int(s['nb_read_frames'])==doc['frames'] and abs(float(s['duration'])*doc['fps']-doc['frames'])<.51,'成片帧数或时长不匹配')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('timeline',type=Path);parser.add_argument('output',type=Path)
    parser.add_argument('--root',type=Path,default=Path.cwd());parser.add_argument('--video',type=Path)
    args=parser.parse_args()
    check(args.output.name.endswith('.vibe.json') and args.output.resolve()!=args.timeline.resolve(),'请选择单独的 .vibe.json 输出文件')
    doc=pack(json.loads(args.timeline.read_text(encoding='utf-8-sig')),args.root.resolve())
    data=json.dumps(doc,ensure_ascii=False,separators=(',',':')).encode()
    check(len(data)<=32000000,'包超过 32 MB，请缩小预览图')
    if args.video:verify(doc,args.video)
    args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_bytes(data)
    print(args.output, len(doc['shots']),'镜',doc['frames'],'帧',len(data),'bytes', '成片已核对' if args.video else '未核对成片')

if __name__=='__main__':
    try:main()
    except (KeyError,ValueError,IndexError,OSError,subprocess.CalledProcessError) as e:sys.exit(f'校验失败：{e}')
