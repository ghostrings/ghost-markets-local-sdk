#!/usr/bin/env python3
"""Build an isolated, local-only variant of the pinned Ember page templates.
No legacy page scripts, remote assets, editable mint profile, or public routes.
The original application files are never modified.
"""
import hashlib,json,re,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
PINS={
 'create.html':'cbc2eb1614e39a764a4aa446951664f83c9fff4f93fd5e5bff0de32a2c78b308',
 'token.html':'85786979043bd7285357038478804e9731d8ccf95ca4cbe5244715b6a6a25da0',
 'partials/header.html':'f424b2193b58a26059a0221cf8503fc4e2a23b143e2ebef5f8aed11e4ebd0980',
 'src/style.css':'f462f613246ed07c202b9426d418a63b74e9887b17d49738f2191041c62b0e08',
 'src/app.css':'9827f507b52c5724b98294d3e471b3b6293b4896ab530d07df176c122063199e',
 'src/market.css':'8e32da2b183bd942f16f8c0397b8acd553890ba5d0ad18250bffded4e8029da4',
 'src/ember.css':'8f936b14ef344eda7809d64bd5fea94277411614c0d344d7272f7587d366ab8b',
 'public/assets/ghost.svg':'eab114d9e6fd3c5b583ddc242da31d4e2e71547430ab404fe47d71e35a683726',
}
def need(ok,msg):
 if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def read_sources(web):
 web=Path(web).resolve(strict=True);result={}
 for n,h in PINS.items():
  p=web/n;need(p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(web),'Unsafe Ember source: '+n)
  b=p.read_bytes();need(sha(b)==h,'Pinned Ember source differs: '+n);result[n]=b
 return result

def one(pattern,s):
 hits=re.findall(pattern,s,re.S);need(len(hits)==1,'Original Ember form structure differs');return hits[0]

def render(src):
 create=src['create.html'].decode();trade=src['token.html'].decode();header=src['partials/header.html'].decode()
 # Keep the actual original form opening tags and submit buttons. The legacy
 # controls and scripts are intentionally excluded: only one fixed local market.
 launch_form=one(r'<form id="launch-form"[^>]*>',create)
 trade_form=one(r'<form id="trade-form"[^>]*>',trade).replace('>', ' hidden>',1)
 launch_button=one(r'<button[^>]*id="launch-button"[^>]*>[^<]*</button>',create).replace('Sign and launch','Create fixed local market')
 trade_button=one(r'<button[^>]*id="trade-button"[^>]*>[^<]*</button>',trade).replace('style="margin-top:18px"','disabled').replace('>Buy<','>Buy 0.1 synthetic SOL<')
 brand=one(r'<a class="brand"[^>]*>.*?</a>',header)
 brand=brand.replace('href="/"','href="create"').replace('src="/assets/ghost.svg"','src="ghost.svg"').replace('privacycash.fun home','Ember local create')
 html=(HERE/'page.template.html').read_text()
 for marker,value in {'@@BRAND@@':brand,'@@LAUNCH_FORM@@':launch_form,'@@TRADE_FORM@@':trade_form,'@@LAUNCH_BUTTON@@':launch_button,'@@TRADE_BUTTON@@':trade_button}.items():
  need(html.count(marker)==1,'Local template marker differs');html=html.replace(marker,value)
 need('@@' not in html,'Unresolved local template marker')
 # This document has no original public scripts, RPC URLs, external navigation,
 # user-selected deployment, or arbitrary token creation inputs.
 need(not re.search(r'(?:src|href)=["\'](?:https?:|/)',html,re.I),'External or absolute URL in local page')
 return html.encode()

def build(web,dest):
 src=read_sources(web);dest=Path(dest);dest.mkdir(mode=0o700,parents=False,exist_ok=False)
 files={'index.html':render(src),'ghost.svg':src['public/assets/ghost.svg']}
 for n in ('style','app','market','ember'):files[n+'.css']=src['src/'+n+'.css']
 for n in ('local.css','routes.js','entry.js'):files[n]=(HERE/n).read_bytes()
 for n,b in files.items():
  with (dest/n).open('xb') as f:f.write(b)
 report={'schema':'GHOST_EMBER_LOCAL_PAGE_BUILD_1','scope':'FIXED_SYNTHETIC_LOCAL_ONLY','originalInputs':PINS,'generatedFiles':{n:sha(b) for n,b in files.items()},'originalApplicationModified':False,'publicHandlersLoaded':False,'production':'BLOCKED'}
 with (dest/'build.json').open('x') as f:json.dump(report,f,sort_keys=True,indent=2);f.write('\n')
 return report
if __name__=='__main__':
 if len(sys.argv)!=3:raise SystemExit('Expected pinned web source and fresh output directory')
 build(Path(sys.argv[1]),Path(sys.argv[2]));print('GHOST_V48_EMBER_LOCAL_PAGE_BUILD PASS')
