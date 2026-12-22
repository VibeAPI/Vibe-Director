"""Trace a trusted local renderer; draw one updated frame without executing user input."""
import ast
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(Path(os.environ['VIBE_RENDERER'])))
import painter as p

source=(Path(os.environ['VIBE_RENDERER'])/'v7-source.txt').read_text()
call_sites={}
for obj in ast.walk(ast.parse(source)):
    if isinstance(obj,ast.Call) and isinstance(obj.func,ast.Name):
        call_sites[(obj.lineno,obj.col_offset)]=ast.get_source_segment(source,obj)

original_put=p.put
nodes=[]
changes={}


def node(kind, value, label, box, caller, field=None):
    # CPython 3.12 positions distinguish multiple drawing calls on the same line.
    import inspect
    pos=inspect.getframeinfo(caller,context=0).positions
    line=caller.f_lineno
    tag=field or f'{kind}:{line}:{pos.col_offset}'
    key=tag if field else tag+':'+str(sum(n['id'].startswith(tag+':') for n in nodes))
    text=changes.get(key,value)
    code=call_sites.get((line,pos.col_offset),source.splitlines()[line-1].strip())
    n=dict(id=key,kind=kind,label=label,original=value,box=box,source=code,line=line,
           function=caller.f_code.co_name)
    nodes.append(n)
    return n,text


def draw_text(x,y,w,n=36,col=p.ivory,k='song',an='mm',limit=1140,stroke=0):
    field=None
    if y==46: field='date' if x==50 else 'kind'
    if y==585: field='who' if shot['art']!='crack' else 'cueRole'
    if y==648: field='words' if shot['art']!='crack' else 'cueText'
    labels={'date':'时地','kind':'性质','who':'发言人','words':'台词','cueRole':'音效标题','cueText':'拟声字'}
    value=shot['kind'] if field=='kind' else w
    record,updated=node('text',value,labels.get(field,'题字'),None,sys._getframe(1),field)
    if field in ('who','cueRole'):
        p.show_role=updated is not None
        p.changed_role=updated
    text=updated if updated is not None else value
    if field=='kind':text+=w[len(value):]
    while n>10 and p.font(n,k).getlength(text)>limit:n-=1
    if p.font(n,k).getlength(text)>limit:raise ValueError('文字过长，请缩短后重试')
    f=p.font(n,k)
    args=dict(font=f,anchor=an,stroke_width=stroke)
    l,t,r,b=p.d.textbbox((int(x),int(y)),text,**args)
    record['box']=[l-6,t-5,r+6,b+5]
    if updated is not None:
        p.d.text((int(x),int(y)),text,fill=col,stroke_fill='#0a101b',**args)


def badge(x,y,w,col=p.gold,n=27):
    record,updated=node('badge',w,'标注',None,sys._getframe(1))
    value=updated if updated is not None else w
    f=p.font(n,'hei');a=f.getlength(value)/2+14
    if x-a<0 or x+a>1280:
        if updated is not None and updated!=w:raise ValueError('标注将超出画面，请缩短文字')
    record['box']=[round(x-a),round(y-24),round(x+a),round(y+23)]
    if updated is not None:
        p.d.rounded_rectangle((x-a,y-24,x+a,y+23),4,fill=(7,13,21,225),outline=col,width=1)
        p.d.text((int(x),int(y-2)),updated,font=f,fill=col,anchor='mm')


def put(i,x,y,w,h=430,angle=0,op=1):
    art=p.asset(i); ratio=min(w/art.width,h/art.height)
    width,height=round(art.width*ratio),round(art.height*ratio)
    if angle:
        width,height=p.I.new('L',(width,height)).rotate(angle,expand=True).size
    x0,y0=round(x-width/2),round(y-height/2)
    _,value=node('asset',p.assets[i].stem,'素材',[x0,y0,x0+width,y0+height],sys._getframe(1))
    if value is not None:original_put(i,x,y,w,h,angle,op)


p.text=draw_text;p.put=put;p.badge=badge


def paint(s,patch):
    global shot,changes
    shot=s;changes=patch;nodes.clear();p.show_role=True
    image=p.draw(s)
    raw=io.BytesIO();image.save(raw,format='JPEG',quality=92,subsampling=0)
    return raw.getvalue(),list(nodes)


if __name__=='__main__':
    req=json.load(sys.stdin)
    try:
        data,index=paint(req['shot'],req['patch'])
        print(json.dumps(dict(image=base64.b64encode(data).decode(),nodes=index),ensure_ascii=False))
    except ValueError as err:
        print(json.dumps(dict(error=str(err)),ensure_ascii=False))
