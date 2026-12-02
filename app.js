import {API,SYMBOLS,COVER_COUNT,ICON_COUNT,STAMP_COUNT} from './data.js?v=0.3.4';
const $=s=>document.querySelector(s), main=$('#main'), enc=new TextEncoder(), dec=new TextDecoder();
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n};
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const bytes=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
const rnd=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const hmac=async(k,s)=>hex(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',bytes(k),{name:'HMAC',hash:'SHA-256'},false,['sign']),enc.encode(s)));
const pad=(n,l=3)=>String(n).padStart(l,'0');
const coverFile=n=>`images/diary${pad(n,4)}.webp`;
const iconFile=n=>`images/icon${pad(n,3)}.webp`;
const stampFile=n=>`images/stamp${pad(n,2)}.webp`;

let state;try{state=JSON.parse(localStorage.getItem('white-diary-v1'))}catch{}
if(!state?.master)state={master:rnd(),books:{},account:null};
const save=()=>localStorage.setItem('white-diary-v1',JSON.stringify(state));
save();

let screen='home', tab='all', generation=0, busy=false, syncQueue=Promise.resolve();
const bk=id=>hmac(state.master,'book:'+id);

async function api(path,method='GET',data,book){
  const headers={};
  if(data!==undefined)headers['Content-Type']='application/json';
  if(book)headers['X-Book-Key']=await bk(book);
  const r=await fetch(API+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data),cache:'no-store'});
  const a=await r.json();
  if(!r.ok)throw Object.assign(new Error(a.error||'通信に失敗しました'),{status:r.status});
  return a;
}
function button(t,fn,cls){const b=el('button',t,cls);b.type='button';b.onclick=fn;return b}
function panel(title){const p=el('section',undefined,'panel');if(title)p.append(el('h2',title));return p}
function start(s){screen=s;document.body.dataset.screen=s;generation++;main.replaceChildren();return generation}
function message(s){main.prepend(el('p',s,'error'))}
function safe(fn){return async()=>{if(busy)return;busy=true;try{await fn()}catch(e){message(e.message)}finally{busy=false}}}
function label(p,t,n){const l=el('label',t);l.append(n);p.append(l);return n}
function input(type='text',placeholder=''){const n=el('input');n.type=type;n.placeholder=placeholder;return n}
const title=b=>b.title||`第${String(b.serial).padStart(3,'0')}冊`;
const legacyMark=n=>SYMBOLS[n%SYMBOLS.length]+String(Math.floor(n/SYMBOLS.length)).padStart(2,'0');
const pick=(count)=>1+Math.floor(Math.random()*count);

function coverData(b){
  const d=b.cover||{};
  if(typeof d.file==='number')return {type:'image',file:d.file};
  return {type:'legacy',data:d};
}
function ageClass(age){
  if(age>=27)return 'age-5';
  if(age>=21)return 'age-4';
  if(age>=14)return 'age-3';
  if(age>=7)return 'age-2';
  return 'age-1';
}
function coverNode(b,selected=false){
  const c=el('div',undefined,'cover '+ageClass(b.age||0)+(selected?' selected':''));
  const info=coverData(b);
  if(info.type==='image'){
    const img=el('img');
    img.src=coverFile(info.file);
    img.alt=title(b)+'の表紙';
    img.loading='lazy';
    c.append(img);
  }else{
    const d=info.data;
    c.classList.add('legacy-cover');
    c.style.setProperty('--c',`hsl(${d.h||0} ${(d.s||40)}% ${(d.l||28)}%)`);
    c.style.setProperty('--r',`${(d.frame||4)*2}px`);
    c.style.setProperty('--a',`${(d.pattern||1)*23}deg`);
    c.append(el('b',SYMBOLS[(d.symbol||0)%SYMBOLS.length]),el('em',String(b.serial||0).padStart(3,'0')),el('i'));
  }
  return c;
}
function iconNode(mark,mine=false,size='normal'){
  const wrap=el('span',undefined,'markicon '+size+(mine?' mine':''));
  const idx=Number(mark);
  if(!Number.isInteger(idx)||idx<1||idx>ICON_COUNT){wrap.append(el('span',`栞 ${idx}`, 'extra-mark'));if(mine)wrap.append(el('small','（あなた）'));return wrap;}
  const img=el('img');
  img.src=iconFile(idx);
  img.alt='栞';
  wrap.append(img);
  if(mine)wrap.append(el('small','（あなた）'));
  
  img.onerror=()=>{wrap.replaceChildren(el('span',`栞 ${idx}`)); if(mine)wrap.append(el('small','（あなた）'));};
  return wrap;
}
function merge(a,b){const out={...a};for(const [id,v] of Object.entries(b||{})){const old=out[id];out[id]=old?{...((v.t||0)>(old.t||0)?v:old),seen:Math.max(old.seen||0,v.seen||0),reported:!!(old.reported||v.reported),reportRead:{...old.reportRead,...v.reportRead},participant:!!(old.participant||v.participant||old.seen||v.seen)}:v}return out}
function touch(id,changes){state.books[id]={...state.books[id],...changes,...(changes.seen!==undefined?{participant:true}:{}),t:Date.now()};save();syncQueue=syncQueue.catch(()=>{}).then(sync);syncQueue.catch(e=>message('引き継ぎ保存に失敗：'+e.message));}
async function derive(id,pw){const key=await crypto.subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveBits']);const bits=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:bytes(id),iterations:600000,hash:'SHA-256'},key,512));return {id,auth:hex(bits.slice(0,32)),crypt:hex(bits.slice(32))}}
async function seal(a,data){const iv=crypto.getRandomValues(new Uint8Array(12)),k=await crypto.subtle.importKey('raw',bytes(a.crypt),'AES-GCM',false,['encrypt']);return hex(iv)+hex(await crypto.subtle.encrypt({name:'AES-GCM',iv},k,enc.encode(JSON.stringify(data))))}
async function unseal(a,blob){const k=await crypto.subtle.importKey('raw',bytes(a.crypt),'AES-GCM',false,['decrypt']);return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(blob.slice(0,24))},k,bytes(blob.slice(24))))) }
async function sync(){const a=state.account;if(!a)return;for(let i=0;i<4;i++){const v=await api('/vault/read','POST',{id:a.id,auth:a.auth});const remote=await unseal(a,v.blob);if(remote.master!==state.master)throw Error('引き継ぎ情報が一致しません');state.books=merge(remote.books,state.books);save();try{await api('/vault','PUT',{id:a.id,auth:a.auth,rev:v.rev,blob:await seal(a,{master:state.master,books:state.books})});return}catch(e){if(e.status!==409)throw e}}throw Error('別端末で更新中です')}
async function shelfData(){const list=await api('/books'), map=new Map(list.map(b=>[b.id,b]));const known=Object.keys(state.books);const results=await Promise.allSettled(known.map(id=>api('/books/'+id,'GET',undefined,id)));for(const r of results)if(r.status==='fulfilled')map.set(r.value.id,r.value);return [...map.values()].sort((a,b)=>{const ap=!!state.books[a.id]?.pin,bp=!!state.books[b.id]?.pin;if(ap!==bp)return bp-ap;return b.updated-a.updated})}

async function home(){
  const g=start('home');
  main.append(el('p','本棚を探しています…','muted'));
  try{
    const books=await shelfData();
    if(g!==generation)return;
    main.replaceChildren();
    const tabs=el('div',undefined,'tabs');
    for(const [v,t] of [['all','すべて'],['public','みんな'],['private','二人'],['pin','ピン']])tabs.append(button(t,()=>{tab=v;home()},tab===v?'active':''));
    main.append(tabs);
    const visible=books.filter(b=>tab==='all'||tab===b.kind||tab==='pin'&&state.books[b.id]?.pin);
    const groups=[['栞を挟んだ日記帳',visible.filter(b=>state.books[b.id]?.pin)],['日記帳の本棚',visible.filter(b=>!state.books[b.id]?.pin)]];
    for(const [labelText,group] of groups){
      if(!group.length)continue;
      main.append(el('h2',labelText));
      const shelf=el('div',undefined,'shelf');
      for(const b of group){
        const card=button('',()=>openBook(b.id),'bookcard');
        card.append(coverNode(b),el('strong',title(b)));
        const meta=el('small');
        meta.textContent=b.age>=30?'白紙に還った':b.kind==='private'?(b.paired?(b.published?'二人の日記帳・公開':'二人の日記帳・非公開'):'返事を待つ二人の日記帳'):'みんなの交換日記';
        const status=el('small');
        status.textContent=b.age>=30?'':(state.books[b.id]?.participant||state.books[b.id]?.seen)&&b.used>(state.books[b.id].seen||0)&&!b.mineLast?'新しい書き込み':b.mineLast?'返事待ち':`${b.used}頁`;
        card.append(meta,status);
        shelf.append(card);
      }
      main.append(shelf);
    }
    if(!visible.length)main.append(el('p','まだ日記帳はありません。','muted'));
  }catch(e){if(g===generation){main.replaceChildren();message(e.message)}}
}

function create(){
  start('new');
  const p=panel('新しい日記帳');
  p.append(el('p','何も書かれていない日記帳が、そこにある。','muted'));
  let kind='public',published=false,id=crypto.randomUUID(),selectedCover=pick(COVER_COUNT);
  const choices=el('div',undefined,'choices');
  const a=button('みんなの交換日記',()=>{kind='public';a.className='active';b.className='';hint.textContent='誰でも読み、続きを書けます。';visibility.hidden=true},'active');
  const b=button('二人の日記帳',()=>{kind='private';b.className='active';a.className='';hint.textContent='最初の頁は相手募集のため全員に公開されます。50〜300頁。';visibility.hidden=false});
  choices.append(a,b);
  const hint=el('p','誰でも読み、続きを書けます。','muted');
  const visibility=el('div');visibility.hidden=true;const pub=el('select');for(const [val,txt] of [['private','非公開（相手確定後は二人のみ）'],['public','公開（相手確定後も誰でも閲覧可能）']]){const o=el('option',txt);o.value=val;pub.append(o)}pub.onchange=()=>{published=pub.value==='public'};label(visibility,'二人の日記帳の公開設定',pub);visibility.append(el('p','公開すると、過去の頁も含めて誰でも読めます。書き込みとスタンプは二人だけです。','muted'));p.append(choices,hint,visibility);
  const name=label(p,'タイトル（任意）',input('text','名前のない日記帳でも構いません'));
  name.maxLength=40;
  const body=el('textarea');body.maxLength=2000;body.placeholder='最初の言葉を書き残す。';label(p,'最初の一頁',body);
  p.append(el('h3','表紙'));
  p.append(el('p','好きな表紙を選べます。選ばなければ、ここで選んだ表紙で作成されます。','muted'));
  const previewWrap=el('div',undefined,'cover-preview');
  const fakeBook={serial:1,title:name.value,cover:{file:selectedCover},age:0};
  let preview=coverNode(fakeBook,true);
  previewWrap.append(preview,button('ランダムに選び直す',()=>{selectedCover=pick(COVER_COUNT);drawPicker();},'ghost'));
  p.append(previewWrap);
  const picker=el('div',undefined,'coverpicker');
  function drawPicker(){
    fakeBook.cover.file=selectedCover;
    const newPreview=coverNode(fakeBook,true);
    preview.replaceWith(newPreview);
    preview=newPreview;
    picker.replaceChildren();
    for(let i=1;i<=COVER_COUNT;i++){
      const item=button('',()=>{selectedCover=i;drawPicker()},'coverpick'+(i===selectedCover?' active':''));
      const img=el('img');img.src=coverFile(i);img.alt=`表紙${i}`;img.loading='lazy';
      item.append(img);
      picker.append(item);
    }
  }
  drawPicker();
  p.append(picker);
  p.append(el('p','作成から30日で白紙に還ります。返事が来るまで、次の頁には書けません。','muted'));
  p.append(button('日記を書き残す',safe(async()=>{
    if(!body.value.trim())throw Error('文章を書いてください');
    let book;
    try{book=await api('/books','POST',{id,kind,title:name.value,body:body.value,coverFile:selectedCover,published:kind==='private'&&published},id)}
    catch(e){
      try{book=await api('/books/'+id,'GET',undefined,id);if(!book.member)throw e}catch{throw e}
    }
    touch(id,{seen:book.used,pin:false});autoPush(id);
    await openBook(id,true);
  }),'primary'));
  main.append(p);
}

async function openBook(id,animate=false){
  const g=start('book');
  main.append(el('p','日記帳を開いています…','muted'));
  try{
    const b=await api('/books/'+id,'GET',undefined,id);
    const entries=b.age>=30?[]:await api('/books/'+id+'/entries','GET',undefined,id);
    if(g!==generation)return;
    main.replaceChildren();
    const p=panel(title(b));
    const top=el('div',undefined,'booktop');
    const meta=el('div',undefined,'bookmeta');
    meta.append(coverNode(b),el('p',`${b.kind==='private'?'二人の日記帳':'みんなの交換日記'}　／　${b.used}頁`));
    const actions=el('div',undefined,'bookactions');
    if(b.member){
      const old=state.books[id]||{};
      touch(id,{seen:b.used,pin:!!old.pin});
      actions.append(button(old.pin?'ピン止め解除':'ピン止め',()=>{touch(id,{pin:!state.books[id].pin});openBook(id)}));
    }
    if(b.kind==='private'){meta.append(el('small',b.paired?(b.published?'公開中・書き込みは二人のみ':'非公開・二人のみ'):(b.published?'相手募集中・確定後も公開':'相手募集中・確定後は非公開')));if(b.isCreator&&b.age<30&&!b.locked){actions.append(button(b.published?'非公開にする':'公開にする',safe(async()=>{if(!confirm(b.published?'非公開に変更しますか？ すでに読まれた内容や保存されたコピーは取り消せません。':'過去の頁を含めて全員に公開します。相手にも了承を得てから変更してください。公開しますか？'))return;await api('/books/'+id+'/visibility','POST',{published:!b.published},id);await openBook(id)})));}}
    const reportToggle=button('管理へ連絡',()=>manage.classList.toggle('open'));
    actions.append(reportToggle);
    top.append(meta,actions);
    p.append(top);

    const manage=el('div',undefined,'managepanel');
    manage.append(el('p','通報はここから行ってください。誤タップ防止のため、操作を分けています。','muted'));
    const manageButtons=el('div',undefined,'actions');
    manageButtons.append(button('この頁を通報',()=>report(id,entries[Math.max(0,(entries.length||1)-1)]?.id)),button('日記帳を通報',()=>report(id,'')));
    manage.append(manageButtons);
    p.append(manage);

    if(b.age>=30){
      const paper=el('div',undefined,'paper '+ageClass(b.age));
      paper.append(el('p','文字はすべて消えてしまった。'));
      p.append(paper);
      main.append(p);
      return;
    }

    let page=Math.max(0,entries.length-1), selectedStamp=1;
    const paper=el('div',undefined,'paper '+ageClass(b.age));
    paper.style.setProperty('--fade',b.age<14?1:b.age<21?.85:b.age<27?.6:.3);
    const paging=el('div',undefined,'row');
    const prev=button('前の頁',()=>{page--;render()}),next=button('次の頁',()=>{page++;render()}),idx=input('number');
    idx.style.width='85px';idx.min=1;idx.max=Math.max(entries.length,1);
    idx.onchange=()=>{page=Math.max(0,Math.min(entries.length-1,Number(idx.value||1)-1));render()};
    paging.append(prev,idx,next);
    const stampPanel=el('div',undefined,'stamppanel');
    const stampGrid=el('div',undefined,'stampgrid');
    const stampGuide=el('p','スタンプを選んだあと、紙の上を押すとその位置に捺せます。','muted');
    function drawStampPicker(){
      stampGrid.replaceChildren();
      for(let i=1;i<=STAMP_COUNT;i++){
        const s=button('',()=>{selectedStamp=i;drawStampPicker();paper.classList.add('stamp-placing')},'stampchoice'+(i===selectedStamp?' active':''));
        const img=el('img');img.src=stampFile(i);img.alt=`スタンプ${i}`;img.loading='lazy';
        img.onerror=()=>{s.textContent=`#${pad(i)}`};
        s.append(img);
        stampGrid.append(s);
      }
    }
    async function placeStamp(ev){
      const current=entries[page];
      if(!current||!b.member)return;
      if(ev.target.closest('.pagehead'))return;
      const rect=paper.getBoundingClientRect();
      const x=Math.max(4,Math.min(96,((ev.clientX-rect.left)/rect.width)*100));
      const y=Math.max(16,Math.min(92,((ev.clientY-rect.top)/rect.height)*100));
      if(current.deleted)return;
      const stamp=selectedStamp;
      await api('/books/'+id+'/stamps','POST',{entry:current.id,stamp,x,y},id);
      // Keep the current page, scroll position, and draft intact.
      if(g!==generation)return;
      current.stamps=[...(current.stamps||[]),{stamp,x,y}];
      if(entries[page]?.id===current.id)render();
      try{
        const fresh=await api('/books/'+id+'/entries','GET',undefined,id);
        if(g!==generation)return;
        const updated=fresh.find(e=>e.id===current.id);
        if(updated){Object.assign(current,updated);if(entries[page]?.id===current.id)render();}
      }catch{ /* Saved stamp remains visible; do not retry a successful POST. */ }
    }
    paper.addEventListener('click',ev=>{ if(paper.classList.contains('stamp-placing')) safe(()=>placeStamp(ev))().then?.(()=>paper.classList.remove('stamp-placing')); });
    function render(){
      const scrollY=window.scrollY;
      const e=entries[page];
      paper.replaceChildren();
      if(!e)return;
      const h=el('div',undefined,'pagehead');
      h.append(el('small',`P.${e.page}　${new Date(e.created).toLocaleDateString('ja-JP',{timeZone:'Asia/Tokyo'})}`), e.deleted?el('span','') : iconNode(e.mark,e.mine));
      const body=el('div',e.deleted?'この頁は破り取られている。':e.body,'body'+(animate?' ink':''));
      paper.append(h,body);
      if(Array.isArray(e.stamps)){
        for(const st of e.stamps){
          const node=el('img',undefined,'stamp');
          node.src=stampFile(st.stamp);
          node.alt='スタンプ';
          node.style.left=st.x+'%';
          node.style.top=st.y+'%';
          node.onerror=()=>{node.replaceWith(el('span',`#${pad(st.stamp)}`,'stamp-fallback'))};
          paper.append(node);
        }
      }
      prev.disabled=page===0;
      next.disabled=page===entries.length-1;
      idx.max=Math.max(entries.length,1);
      idx.value=page+1;
      manageButtons.replaceChildren(button('この頁を通報',()=>report(id,e.id)),button('日記帳を通報',()=>report(id,'')));
      if(paper.isConnected&&window.scrollY!==scrollY)window.scrollTo({top:scrollY,behavior:'instant'});
    }
    render();
    const paperFrame=el('div',undefined,'paper-frame');paperFrame.append(paper);p.append(paperFrame,paging);const fitPaper=()=>{const width=paperFrame.clientWidth;if(width>0)paper.style.zoom=String(Math.min(width,720)/480)};const observer=new ResizeObserver(()=>{if(g!==generation){observer.disconnect();return}fitPaper()});observer.observe(paperFrame);requestAnimationFrame(fitPaper);
    if(b.max!==null){
      p.append(el('p',`残り ${b.max-b.used} / ${b.max} 頁`));
      const pr=el('progress');pr.max=b.max;pr.value=b.used;p.append(pr);
    }
    if(b.member){
      drawStampPicker();
      stampPanel.append(el('h3','スタンプ'),stampGuide,stampGrid);
      p.append(stampPanel);
    }
    if(b.canWrite){
      const t=el('textarea');t.maxLength=2000;t.placeholder='続きを書く…';const draftKey='draft:'+id;t.value=sessionStorage.getItem(draftKey)||'';t.oninput=()=>sessionStorage.setItem(draftKey,t.value);
      let requestId=crypto.randomUUID();
      p.append(t,button('続きを書き残す',safe(async()=>{if(!t.value.trim())throw Error('文章を書いてください');await api('/books/'+id+'/entries','POST',{body:t.value,requestId},id);sessionStorage.removeItem(draftKey);touch(id,{seen:b.used+1,pin:!!state.books[id]?.pin});autoPush(id);await openBook(id,true)}),'primary'));
    }else{
      p.append(el('p',b.kind==='private'&&b.paired&&!b.member?'閲覧専用の日記帳です。':b.mineLast&&!(b.max!==null&&b.used>=b.max)&&!b.locked?'返事を待っています。':'これ以上書き込めません。','muted'));
    }
    const bottomActions=el('div',undefined,'actions');
    bottomActions.append(button('最新の頁を確認',()=>openBook(id)));
    p.append(bottomActions);
    main.append(p);
  }catch(e){if(g===generation){main.replaceChildren();message(e.message)}}
}

function report(id,entry){
  start('report');
  const p=panel('管理へ連絡');
  const typeText=entry?'この頁について管理へ連絡します。':'この日記帳について管理へ連絡します。';
  p.append(el('p',typeText,'muted'));
  const reason=el('select');
  for(const s of ['誹謗中傷・嫌がらせ','個人情報','荒らし','不適切な内容','その他'])reason.append(el('option',s));
  label(p,'理由',reason);
  const detail=el('textarea');detail.maxLength=1000;label(p,'補足（任意）',detail);
  p.append(button('通報する',safe(async()=>{touch(id,{reported:true});await api('/books/'+id+'/report','POST',{entry,reason:reason.value,detail:detail.value},id);autoPush(id,'report');await notices();main.prepend(el('p','通報を受け付けました。'))}),'primary'),button('戻る',()=>openBook(id)));
  main.append(p);
}

async function reportNotices(){
 const ids=Object.keys(state.books); // includes older participating books
 const results=await Promise.allSettled(ids.map(async id=>({book:id,rows:await api('/books/'+id+'/report-status','GET',undefined,id)})));
 return results.filter(r=>r.status==='fulfilled').flatMap(r=>r.value.rows.map(v=>({...v,book:r.value.book}))).sort((a,b)=>b.created-a.created);
}
const unreadReport=r=>!!r.resolved&&!state.books[r.book]?.reportRead?.[r.id];
async function refreshBadge(){
 const owner=state.master;const [list,reports]=await Promise.all([shelfData(),reportNotices()]);if(owner!==state.master)return;
 const n=list.filter(b=>(state.books[b.id]?.participant||state.books[b.id]?.seen)&&b.age<30&&b.used>(state.books[b.id].seen||0)&&!b.mineLast).length+reports.filter(unreadReport).length;
 $('#notice').textContent=n?`お知らせ (${n})`:'お知らせ';
}
async function notices(){
 const g=start('notice'),owner=state.master;const p=panel('日記帳からのお知らせ');main.append(p);
 try{const [books,reports]=await Promise.all([shelfData(),reportNotices()]);if(g!==generation||owner!==state.master)return;
 const ns=books.filter(b=>(state.books[b.id]?.participant||state.books[b.id]?.seen)&&b.age<30&&b.used>(state.books[b.id].seen||0)&&!b.mineLast);
 for(const b of ns)p.append(button(`${title(b)} — 新しい言葉が綴られています`,()=>openBook(b.id)));
 if(reports.length){p.append(el('h3','管理からのお知らせ'));for(const r of reports){const item=el('div',undefined,'report-notice'+(unreadReport(r)?' unread':''));item.append(el('strong',`第${pad(r.serial)}冊への通報`),el('p',r.resolved?'管理人が通報内容を確認し、対応を完了しました。':'管理人の対応をお待ちください。'));if(unreadReport(r)){const read=button('確認しました',()=>{touch(r.book,{reportRead:{...state.books[r.book]?.reportRead,[r.id]:true}});notices()});item.append(read)}p.append(item)}}
 if(!ns.length&&!reports.length)p.append(el('p','新しいお知らせはありません。','muted'));refreshBadge().catch(()=>{});
 }catch(e){if(g===generation)message(e.message)}
}

// Device-specific settings are not stored in the encrypted account vault.
const pushStoreKey='white-diary-push-v1';
let pushPrefs;try{pushPrefs=JSON.parse(localStorage.getItem(pushStoreKey))}catch{}
if(!pushPrefs||!pushPrefs.records)pushPrefs={enabled:false,auto:true,admin:true,records:{}};
const pushSave=()=>localStorage.setItem(pushStoreKey,JSON.stringify(pushPrefs));
const pushSupported=()=>('serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window);
const pushId=(id,kind)=>id+':'+kind;
const appBase=new URL('./',location.href);
function pushScope(token){return new URL('push/'+token+'/',appBase).href}
function decode64(s){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0))}
async function activeReg(reg){for(let i=0;i<100;i++){if(reg.active?.state==='activated')return reg;await new Promise(r=>setTimeout(r,100))}throw Error('通知の準備に時間がかかっています。再度お試しください。')}
const preparedPush=new Map();
let preparedKey=null;
async function preparePush(id,kind='book'){
 const k=pushId(id,kind),old=pushPrefs.records[k];if(old&&old.owner!==state.master)throw Error('以前の利用者の通知を解除してください。');
 if(preparedPush.has(k))return preparedPush.get(k);
 const token=old?.token||crypto.randomUUID(),owner=state.master;
 const reg=await activeReg(await navigator.serviceWorker.register(new URL('sw.js?v=0.3.4',appBase),{scope:pushScope(token)}));
 const sub=await reg.pushManager.getSubscription();const v={token,reg,sub,owner};preparedPush.set(k,v);return v;
}
async function enablePush(id,kind='book'){
 if(!pushSupported()||Notification.permission!=='granted')throw Error('先にこの端末の通知を許可してください。');
 const k=pushId(id,kind),old=pushPrefs.records[k],v=preparedPush.get(k);
 if(!v||v.owner!==state.master||!preparedKey)throw Error('通知の準備中です。通知設定を開き直してからお試しください。');
 // subscribe is invoked directly in the click handler, before any await when no subscription exists.
 let sub;try{sub=v.sub||await v.reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:preparedKey})}catch(e){throw Error('端末の通知登録に失敗しました（'+e.name+'）。ホーム画面から開き、もう一度ONを押してください。')}
 const j=sub.toJSON();try{await api('/books/'+id+'/push','POST',{action:'on',kind,endpoint:sub.endpoint,p256dh:j.keys?.p256dh,auth:j.keys?.auth},id)}catch(e){if(!old){await sub.unsubscribe().catch(()=>{});v.sub=null}throw e}
 v.sub=sub;
 if(old?.endpoint&&old.endpoint!==sub.endpoint)await api('/books/'+id+'/push','POST',{action:'off',kind,endpoint:old.endpoint},id).catch(()=>{});
 pushPrefs.records[k]={id,kind,token:v.token,endpoint:sub.endpoint,owner:state.master};pushSave();
}
async function disablePush(id,kind='book'){
 const k=pushId(id,kind),r=pushPrefs.records[k];if(!r)return;
 const regs=await navigator.serviceWorker.getRegistrations();const reg=regs.find(x=>x.scope===pushScope(r.token));
 if(r.owner===state.master)await api('/books/'+id+'/push','POST',{action:'off',kind,endpoint:r.endpoint},id);
 if(reg){const sub=await reg.pushManager.getSubscription();if(sub)await sub.unsubscribe();await reg.unregister()}
 delete pushPrefs.records[k];preparedPush.delete(k);pushSave();
}
async function stopAllPush(){for(const r of Object.values(pushPrefs.records))await disablePush(r.id,r.kind);pushPrefs.enabled=false;pushSave()}
let pushQueue=Promise.resolve();
function autoPush(id,kind='book'){
 if(!pushPrefs.enabled||!pushSupported()||Notification.permission!=='granted'||(kind==='book'?!pushPrefs.auto:!pushPrefs.admin))return;
 if(pushPrefs.records[pushId(id,kind)]||pushPrefs.disabled?.[pushId(id,kind)])return;
 const owner=state.master;pushQueue=pushQueue.catch(()=>{}).then(async()=>{if(pushPrefs.enabled&&owner===state.master){const {key}=await api('/push/key');if(key)preparedKey=decode64(key);await preparePush(id,kind);return enablePush(id,kind)}}).catch(()=>{});
}
function settingsMenu(){start('settings-menu');const p=panel('設定');p.append(button('引き継ぎ',settings,'settings-item'),button('通知設定',notificationSettings,'settings-item'),el('p','現在のアプリ：v0.3.4','muted'),button('最新バージョンを確認',safe(async()=>{const r=await fetch(new URL('version.json?t='+Date.now(),appBase),{cache:'no-store'});if(!r.ok)throw Error('最新版を確認できません');const v=await r.json();message('公開中：v'+v.version+' ／ 現在：v0.3.4')})),button('アプリを更新',safe(async()=>{if('serviceWorker' in navigator){const regs=await navigator.serviceWorker.getRegistrations();await Promise.allSettled(regs.filter(r=>r.scope.startsWith(new URL('push/',appBase).href)).map(r=>r.update()))}const u=new URL(appBase);u.searchParams.set('refresh',Date.now());location.replace(u.href)})),button('本棚へ戻る',home));main.append(p)}
function howTo(p){const d=el('details',undefined,'push-help');d.open=true;d.append(el('summary','通知設定の How to（端末別）'));for(const [heading,body] of [
 ['Windows・Mac（Chrome / Edge / Safari）','① このサイトを開く。② 設定 → 通知設定 → この端末で通知を有効にする。③ ブラウザの確認で許可。④ OSの通知設定でもブラウザの通知を許可。'],
 ['Android（Chromeなど）','① ブラウザでこのサイトを開く。② 設定 → 通知設定から許可する。③ Androidの設定でブラウザの通知が許可されていることを確認。'],
 ['iPhone・iPad（iOS / iPadOS 16.4以降）','① Safariでこのサイトを開く。② 共有ボタン → ホーム画面に追加。③ ホーム画面に追加したアイコンから開く。④ 設定 → 通知設定 → この端末で通知を有効にする → 許可。⑤ iPhoneの設定 → 通知でこのWebアプリを確認。'],
 ['引き継ぎ・通知が届かない場合','iPhoneでは新しい日記帳の通知登録に個別のON操作が必要な場合があります。以前のON設定はテスト通知で再登録されます。新しい端末では通知を再設定してください。通知拒否を解除するにはブラウザのサイト設定またはOSの通知設定を確認してください。集中モード、省電力設定、通信状態によって遅れることがあります。日記帳ごとにONにしたあとテスト通知をお試しください。']]){d.append(el('h3',heading),el('p',body))}p.append(d)}
async function notificationSettings(){
 const g=start('push-settings'),p=panel('通知設定');main.append(p);p.append(el('p','通知はこの端末だけに設定されます。OFFにしてもアプリ内のお知らせは届きます。','muted'));
 if(!pushSupported())p.append(el('p','このブラウザではプッシュ通知を利用できません。iPhone・iPadはホーム画面に追加してから開いてください。','error'));
 else{
  p.append(el('p','端末の通知許可：'+({granted:'許可済み',denied:'拒否されています',default:'未設定'}[Notification.permission])));
  p.append(button(pushPrefs.enabled?'この端末のプッシュ通知を停止':'この端末で通知を有効にする',safe(async()=>{
   if(pushPrefs.enabled){pushPrefs.enabled=false;pushSave();await pushQueue;await stopAllPush();return notificationSettings()}
   const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('通知が許可されませんでした。端末の設定を確認してください。');
   const {key}=await api('/push/key');if(!key)throw Error('管理人による通知設定がまだ完了していません。');preparedKey=decode64(key);pushPrefs.enabled=true;pushSave();await notificationSettings();
  }),'primary'));
  for(const [field,txt] of [['auto','新しく参加する日記帳の通知を自動でON'],['admin','管理からのお知らせの通知をON']]){const l=el('label',undefined,'push-toggle'),c=el('input');c.type='checkbox';c.checked=pushPrefs[field];c.onchange=safe(async()=>{pushPrefs[field]=c.checked;pushSave();if(field==='admin'){if(!c.checked){for(const r of Object.values(pushPrefs.records).filter(r=>r.kind==='report'))await disablePush(r.id,r.kind)}else if(pushPrefs.enabled){for(const id of Object.keys(state.books).filter(id=>state.books[id]?.reported)){try{await preparePush(id,'report');await enablePush(id,'report')}catch(e){message(e.message)}}}}});l.append(c,el('span',txt));p.append(l)}
  p.append(el('h3','日記帳ごとの更新通知'),el('p','参加済みの日記帳から選べます。','muted'));
  try{const books=(await shelfData()).filter(b=>b.member&&b.age<30);if(g!==generation)return;
   if(pushPrefs.enabled&&Notification.permission==='granted'){const {key}=await api('/push/key');if(key)preparedKey=decode64(key);}
   if(g!==generation)return;
   for(const b of books){const k=pushId(b.id,'book'),row=el('div',undefined,'push-book'),info=el('div',undefined,'push-book-info');info.append(coverNode(b),el('strong',title(b)));const actions=el('div',undefined,'push-book-actions'),on=!!pushPrefs.records[k];const toggle=button(on?'ON → OFF':'OFF → ON',safe(async()=>{if(on){await disablePush(b.id);pushPrefs.disabled={...pushPrefs.disabled,[k]:true};pushSave()}else{if(!pushPrefs.enabled)throw Error('先にこの端末の通知を有効にしてください。');await enablePush(b.id);delete (pushPrefs.disabled||{})[k];pushSave()}await notificationSettings()}),on?'active':'');actions.append(toggle);if(on)actions.append(button('テスト通知',safe(async()=>{await enablePush(b.id);const r=pushPrefs.records[k];await api('/books/'+b.id+'/push','POST',{action:'test',kind:'book',endpoint:r.endpoint},b.id);message('通知サービスがテスト通知を受け付けました。端末をご確認ください。')})));row.append(info,actions);p.append(row);if(pushPrefs.enabled&&Notification.permission==='granted'){for(const btn of actions.querySelectorAll('button'))btn.disabled=true;preparePush(b.id).then(()=>{for(const btn of actions.querySelectorAll('button'))btn.disabled=false}).catch(e=>{row.append(el('p','通知準備エラー：'+e.message,'error'));if(on)toggle.disabled=false})}}
   if(!books.length)p.append(el('p','まだ参加している日記帳はありません。','muted'));
   if(pushPrefs.enabled&&pushPrefs.admin){const ids=Object.keys(state.books).filter(id=>state.books[id]?.reported);if(ids.length)p.append(el('h3','通報への対応通知'));for(const id of ids){const btn=button('通報への通知を登録・更新',safe(async()=>{await enablePush(id,'report');btn.textContent='登録済み（更新可能）'}));btn.disabled=true;p.append(btn);preparePush(id,'report').then(()=>{btn.disabled=false}).catch(e=>p.append(el('p','通報通知の準備エラー：'+e.message,'error')));}}
  }catch(e){if(g===generation)p.append(el('p',e.message,'error'))}
 }
 if(g!==generation)return;howTo(p);p.append(button('設定へ戻る',settingsMenu));
}

function settings(){
  start('settings');
  const p=panel('あなたの記録');
  p.append(el('p','名前は必要ありません。引き継ぎ情報を設定すると別の端末でも同じ栞を使えます。忘れた場合、管理人による再発行はできません。'));
  if(state.account){
    p.append(el('p','引き継ぎID：'+state.account.id),button('IDをコピー',()=>navigator.clipboard.writeText(state.account.id)),button('引き継ぎ情報を同期',safe(async()=>{await sync();message('同期しました')})));
  }else{
    const pw=label(p,'引き継ぎパスワード',input('password','12文字以上')),cf=label(p,'確認',input('password'));
    p.append(button('引き継ぎ情報を設定',safe(async()=>{if(pw.value.length<12||pw.value!==cf.value)throw Error('12文字以上・確認欄と一致するパスワードを入力してください');const a=await derive(rnd(),pw.value);await api('/vault','POST',{id:a.id,auth:a.auth,blob:await seal(a,{master:state.master,books:state.books})});state.account=a;save();settings()}),'primary'));
  }
  const r=panel('別の端末から引き継ぐ');
  const id=label(r,'引き継ぎID',input()),pw=label(r,'パスワード',input('password'));
  r.append(button('引き継ぐ',safe(async()=>{if(!/^[a-f0-9]{64}$/.test(id.value.trim()))throw Error('引き継ぎIDを確認してください');if(!confirm('現在この端末にある記録を置き換えます。よろしいですか？'))return;const a=await derive(id.value.trim(),pw.value),v=await api('/vault/read','POST',{id:a.id,auth:a.auth}),data=await unseal(a,v.blob);await pushQueue;await stopAllPush();pushPrefs.disabled={};pushSave();preparedPush.clear();state={...data,account:a};save();home()}),'primary'));
  p.append(button('設定へ戻る',settingsMenu));main.append(p,r);
}

$('#home').onclick=home;$('#new').onclick=create;$('#notice').onclick=notices;$('#settings').onclick=settingsMenu;
if(new URL(location.href).searchParams.get('notice')==='1')notices();else home();
refreshBadge().catch(()=>{});
setInterval(async()=>{if(screen==='home'&&!busy)home();try{await refreshBadge()}catch{}},45000);
