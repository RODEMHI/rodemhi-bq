# 사용법: python3 tools/apply_verses.py
# tools/암송구절_개역개정_입력표.csv 의 "개역개정 본문" 칸에 붙여넣은 본문으로
# 암송 말씀 문항(구절→장절, 장절→구절)을 다시 만들어 data/questions.json에 반영합니다.
# 칸이 비어 있는 구절은 기존 개역한글 본문을 그대로 씁니다.
import csv,json,random,os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FULL={'창':'창세기','출':'출애굽기','레':'레위기','민':'민수기','신':'신명기','수':'여호수아','삼상':'사무엘상','대하':'역대하','느':'느헤미야','욥':'욥기','시':'시편','잠':'잠언','전':'전도서','사':'이사야','렘':'예레미야','애':'예레미야애가','겔':'에스겔','단':'다니엘','호':'호세아','욜':'요엘','암':'아모스','미':'미가','합':'하박국','슥':'스가랴','말':'말라기','마':'마태복음','막':'마가복음','눅':'누가복음','요':'요한복음','행':'사도행전','롬':'로마서','고전':'고린도전서','고후':'고린도후서','갈':'갈라디아서','엡':'에베소서','빌':'빌립보서','골':'골로새서','살전':'데살로니가전서','딤전':'디모데전서','딤후':'디모데후서','히':'히브리서','약':'야고보서','벧전':'베드로전서','요일':'요한일서','요삼':'요한삼서','계':'요한계시록'}
L=[]
for r in csv.DictReader(open(os.path.join(ROOT,'tools/암송구절_개역개정_입력표.csv'),encoding='utf-8-sig')):
    ref=r['장절'].strip();b,cv=ref.split(' ');c,v=cv.split(':')
    new=r['개역개정 본문(여기에 붙여넣기)'].strip().replace("'",'’')
    L.append(dict(ref=ref,lv=int(r['난이도']),t=new or r['현재 본문(개역한글)'].strip(),ver='개역개정' if new else '개역한글',b=b,
        name=FULL[b]+' '+c+('편 ' if b=='시' else '장 ')+v+'절'))
short=lambda t,n=40:t if len(t)<=n else t[:n].rstrip()+'…'
rnd=random.Random(7);out=[]
for x in L:
    same=[y for y in L if y['b']==x['b'] and y is not x];others=[y for y in L if y is not x];ds=[]
    if same:ds.append(rnd.choice(same))
    while len(ds)<3:
        y=rnd.choice(others)
        if y not in ds:ds.append(y)
    src=x['ref']+' ('+x['ver']+')'
    out.append([x['lv'],'말씀','다음 말씀은 성경 어디에 있나요? 「'+x['t']+'」',[x['name']]+[d['name'] for d in ds],src,'암송 말씀'])
    ds2=[]
    while len(ds2)<3:
        y=rnd.choice(others)
        if y not in ds2 and short(y['t'])!=short(x['t']):ds2.append(y)
    out.append([min(x['lv']+1,5),'말씀',x['name']+' 말씀은?',[short(x['t'])]+[short(d['t']) for d in ds2],src,'암송 말씀'])
p=os.path.join(ROOT,'data/questions.json');raw=open(p,encoding='utf-8').read();d=json.loads(raw)
d['items']=[i for i in d['items'] if i[5]!='암송 말씀']+out
head=raw[:raw.index('"items"')]
open(p,'w',encoding='utf-8').write(head+'"items":[\n'+',\n'.join(json.dumps(i,ensure_ascii=False) for i in d['items'])+'\n]}\n')
n=sum(1 for x in L if x['ver']=='개역개정')
print(f'암송 {len(L)}구절 중 개역개정 {n}구절 반영, 문항 {len(out)}개, 전체 {len(d["items"])}개')
