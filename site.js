(() => {
  'use strict';
  const $=(s,p=document)=>p.querySelector(s);
  const mount=$('#site'),drawer=$('#drawer'),search=$('#search'),zoom=$('#lightbox');
  let view,tag,page;
  const mobile=matchMedia('(max-width: 820px)'),reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const demo=document.documentElement.dataset.mode==='preview';
  const dimensional=demo?'../dimensional-service-preview/':'https://dimensional-service.ch/dimensional-service/';
  const studioMail='info@atelier-lomann.ch';
  const base='./#nav';
  const tagLink=t=>'?tag='+encodeURIComponent(t);
  const color=t=>({Produkt:'#8162ff',Grafik:'#97b291',Szenografie:'#ff6262'})[t]||'#000';
  const icon=t=>({Produkt:'product',Grafik:'plus-graphic-new',Szenografie:'scenography'})[t]||'arrow-black';
  let data,projects,selection,openSearch,searchState;
  const videos=new Map();
  let scene=new AbortController();
  const plain=e=>!e.button&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey;
  function add(p,tag,cls='',text){
    const el=document.createElement(tag);el.className=cls;
    if(text!=null)el.textContent=text;
    p.append(el);return el;
  }
  function anchor(p,cls,label,path){
    const el=add(p,'a',cls,label);
    if(path&&!/^\s*(javascript|data|vbscript):/i.test(path))el.href=path;
    return el;
  }
  function button(p,cls,label,action){
    const el=add(p,'button',cls);el.setAttribute('aria-label',label);
    el.onclick=action;return el;
  }
  function still(p,url,alt='',eager=false){
    const im=add(p,'img');im.alt=alt;im.decoding='async';
    if(!eager)im.loading='lazy';
    if(url)im.src=url;return im;
  }
  function motion(el,keyframes,duration=275,easing='cubic-bezier(.2,.78,.22,1)'){
    if(!reduce.matches&&el.animate)return el.animate(keyframes,{duration,easing});
  }
  // Keep the outgoing frame opaque. Only remove layers below a completed fade,
  // since another gesture may already have added the next photograph above it.
  function swapImage(frame,pic,show){
    frame.pendingImage=pic;
    const reveal=()=>{
      if(frame.pendingImage!==pic||!frame.isConnected)return;
      const previous=[...frame.children];
      frame.append(pic);show();
      if(!previous.length)return;
      const clear=()=>previous.forEach(layer=>layer.remove());
      const fade=motion(pic,[{opacity:0},{opacity:1}],frame.closest('#lightbox')?210:145,'ease-out');
      if(fade)fade.finished.then(clear,clear);else clear();
    };
    if(!pic.decode||(!frame.children.length&&frame.closest('#lightbox')))reveal();
    else pic.decode().then(reveal,()=>{if(pic.naturalWidth)reveal()});
  }
  const isMovie=f=>f.video||/\.(mov|mp4|webm|m4v)(?:[?#]|$)/i.test(f.src);
  const movieInfo=f=>f.src&&f.videoMeta?.src===f.src?f.videoMeta:null;
  const moviePoster=f=>f.poster||movieInfo(f)?.poster;
  const hasDialog=()=>!!$('dialog[open]');
  const observer='IntersectionObserver' in window?new IntersectionObserver(entries=>{
    for(const e of entries)if(e.target.isConnected){videos.set(e.target,e.isIntersecting);updateMovie(e.target)}
  },{threshold:.1}):null;
  function updateMovie(v){
    if(!videos.get(v)||document.hidden||hasDialog()){
      v.muted=true;v.pause();return;
    }
    if(!v.src)v.src=v.dataset.url;
    if(reduce.matches||navigator.connection?.saveData){v.pause();v.controls=true;return}
    v.play().catch(err=>{if(err.name!=='AbortError')v.controls=true});
  }
  const syncMovies=()=>videos.forEach((_,v)=>updateMovie(v));
  document.addEventListener('visibilitychange',syncMovies);
  reduce.addEventListener('change',syncMovies);
  // These imported loops have no audio track. Use exact media paths, since
  // replacing an item in the editor can give the same project a new soundtrack.
  const silentFilms=new Set([
    ...['5a8590c8704737df','c2e39abe0722db64','9dee413b8a5b520c','96ce1a0f6a68d9fa',
      'd2dac3d767b0d5f2','4a88d736b9b16ade','89e674314d167dae','b8e71ab4e604d37e',
      '82b3b8893f7df094','f6fb89fa263583a0','bc8a0f44b5af431f','870f12ffc0cd6998',
      '524385f406a77632','0ca688f653bc73c3'].map(id=>'assets/films/'+id+'.mp4'),
    ...['2024/04/1','2023/08/dimensional-1','2023/08/1Main','2023/08/Composition-3',
      '2023/08/Composition-1-1','2023/08/2Beer-Tap-Insta-1080','2023/08/38_2',
      '2023/08/1080FINAL-3-1','2023/08/main','2023/08/244363317_194613689444082_8856935604038427913_n',
      '2023/08/MB-2','2023/08/mf2','2023/08/mf1-short'].map(id=>'https://atelier-lomann.ch/wp-content/uploads/'+id+'.mp4')
  ]);
  function media(container,f){
    if(!isMovie(f))return still(container,f.src,f.alt||'');
    const meta=movieInfo(f),poster=moviePoster(f);
    if(!f.ratio&&meta?.width>0&&meta.height>0)container.style.aspectRatio=meta.width+' / '+meta.height;
    const v=add(container,'video');v.muted=v.defaultMuted=v.loop=v.playsInline=true;
    v.setAttribute('aria-label',f.alt||'Film');v.dataset.url=f.src;v.preload='none';
    if(poster)v.poster=poster;
    const sound=button(container,'film-sound','Ton',()=>{
      if(sound.hidden||v.controls)return;
      for(const other of videos.keys())if(other!==v)other.muted=true;
      v.muted=!v.muted;
      syncSound();
    });
    const syncSound=()=>{
      sound.hidden=meta?.hasAudio===false||silentFilms.has(f.src)||(v.readyState>=1&&v.audioTracks?.length===0)||
        (v.readyState>=2&&v.mozHasAudio===false);
      sound.setAttribute('aria-pressed',String(!v.muted));
    };
    v.onvolumechange=v.onloadedmetadata=v.onloadeddata=syncSound;
    v.audioTracks?.addEventListener?.('addtrack',syncSound);
    v.audioTracks?.addEventListener?.('removetrack',syncSound);
    syncSound();
    v.onclick=()=>{if(!sound.hidden&&!v.controls)sound.click()};
    if(observer)observer.observe(v);else{videos.set(v,true);updateMovie(v)}
    return v;
  }
  const drawerEase='cubic-bezier(.52,.16,.24,1)';
  function openDialog(el,animate=true){
    el.leaving?.cancel();el.leaving=null;
    el.classList.remove('closing');
    el.showModal();syncMovies();
    if(!animate)return;
    el.entering=el===drawer?motion(el,[{transform:'translateX(100%)'},{transform:'none'}],300,drawerEase):
      motion(el,[{opacity:0},{opacity:1}],190);
  }
  function dismiss(el){
    if(el.leaving)return;
    const end=()=>{el.leaving=null;el.close()};
    el.classList.add('closing');
    const style=getComputedStyle(el);
    const frames=el===drawer?[{transform:style.transform},{transform:'translateX(100%)'}]:[{opacity:style.opacity},{opacity:0}];
    el.entering?.cancel();el.entering=null;
    el.leaving=motion(el,frames,el===drawer?300:165,el===drawer?drawerEase:undefined);
    if(el.leaving)el.leaving.finished.then(end,()=>{});
    else end();
  }
  for(const el of [drawer,search,zoom]){
    $('.close',el).onclick=()=>dismiss(el);
    el.oncancel=e=>{e.preventDefault();dismiss(el)};
    el.addEventListener('close',()=>{if(!el.open){el.entering?.cancel();el.entering=null}syncMovies()});
    el.onclick=e=>{if(e.target===el&&e.clientX<el.getBoundingClientRect().left)dismiss(el)};
  }
  function menuButton(p,extra=''){
    const b=button(p,'filter '+extra,'Menü öffnen',()=>openDialog(drawer));
    b.setAttribute('aria-controls','drawer');return b;
  }
  function nav(p,active='projekte'){
    const n=add(p,'nav','primary');n.id='nav';
    for(const [label,path] of [['Projekte',base],['About','?page=about'],['Services','?page=services']]){
      const a=anchor(n,'nav-link',label,path);
      if(label.toLowerCase()===active)a.setAttribute('aria-current','page');
    }
    button(n,'magnifier','Suche',()=>openSearch());
    menuButton(n);
    if(!$('.floating'))menuButton(p,'floating');
  }
  function choices(){
    const panel=$('#choices');
    panel.replaceChildren();
    const group=add(panel,'nav','categories');
    for(const t of data.tags){
      const a=anchor(group,'category',t,tagLink(t));a.style.setProperty('--icon','url(assets/ui/'+icon(t)+'.svg)');
      a.style.setProperty('--color',color(t));if(t===tag)a.setAttribute('aria-current','page');
    }
    const find=button(panel,'nav-link find','Suche',()=>openSearch());
    find.textContent='Suche';
    const types=add(panel,'nav','views');
    for(const [t,label,symbol] of [['overview','Overview','default-1'],['grid','Grid','grid-1'],['index','Index','index-1']]){
      const a=anchor(types,'view',label,t==='overview'?base:'?view='+t);
      a.style.setProperty('--icon','url(assets/ui/'+symbol+'.svg)');
      if(!tag&&!page&&!selection&&t===(view||'overview'))a.setAttribute('aria-current','page');
    }
    const phone=add(panel,'nav','phone-links');
    for(const [title,href]of [['Projekte',base],['Services','?page=services'],['About','?page=about']]){
      const a=anchor(phone,'nav-link',title,href);
      if(title.toLowerCase()===(page||'projekte'))a.setAttribute('aria-current','page');
    }
  }
  function footer(p,tools=false){
    const f=add(p,'footer');
    if(tools){
      const actions=add(f,'div','foot-tools');
      anchor(actions,'up','','#top').setAttribute('aria-label','Nach oben');
      button(actions,'magnifier','Suche',()=>openSearch());
    }
    const message=add(f,'div','contact','Schreib uns:');add(message,'br');
    anchor(message,'',studioMail,'mailto:'+studioMail);message.append(' oder komm vorbei.');
    const two=add(f,'div','location');
    const addr=anchor(two,'address','¬  Atelier Lomann GmbH\n→  Pumpwerkstrasse 41\n   8105 Regensdorf (ZH)','https://www.google.com/maps/search/?api=1&query=Pumpwerkstrasse+41+8105+Regensdorf');
    addr.setAttribute('aria-label',addr.textContent);
    const links=add(two,'div');
    links.append('(E) ');anchor(links,'',studioMail,'mailto:'+studioMail);links.append('\n(@) ');
    anchor(links,'','atelierlomann','https://www.instagram.com/atelierlomann/');links.append('\n(→) ');
    anchor(links,'','Dimensional Service',dimensional);
  }

  function hero(){
    const intro=add(mount,'section','intro');intro.id='top';
    const {signal}=scene;
    const slides=data.pages.home.filter(s=>s.image||s.mobileImage);
    if(slides.length){
      let current=0,target=0,timer,start,request=0;
      const layers=slides.map((s,i)=>{
        const picture=add(intro,'picture',i?'':'active');
        if(s.mobileImage){let src=add(picture,'source');src.media=mobile.media;src.dataset.path=s.mobileImage}
        const img=add(picture,'img');img.alt='';img.dataset.path=s.image||s.mobileImage;
        if(!i)img.fetchPriority='high';
        return picture;
      });
      function load(n){
        const el=layers[n],img=$('img',el),source=$('source',el);
        if(!img.src){if(source)source.srcset=source.dataset.path;img.src=img.dataset.path}
        return img;
      }
      const cycle=()=>{
        clearTimeout(timer);
        if(!signal.aborted&&!reduce.matches&&!document.hidden&&scrollY<innerHeight&&!hasDialog()&&slides.length>1)
          timer=setTimeout(()=>show(1),3200);
      };
      function show(delta){
        const id=++request;
        target=(target+delta+slides.length)%slides.length;
        const i=target,img=load(i);
        clearTimeout(timer);
        const reveal=()=>{
          if(signal.aborted||id!==request)return;
          if(i===current){cycle();return}
          layers[current].classList.remove('active');current=i;layers[i].classList.add('active');cycle();
        };
        const retry=()=>{
          if(signal.aborted||id!==request)return;
          if(img.naturalWidth)reveal();else cycle();
        };
        if(img.decode)img.decode().then(reveal,retry);
        else if(img.complete)reveal();else{img.onload=reveal;img.onerror=retry}
      }
      load(0);cycle();
      intro.onpointerdown=e=>{start=!e.button&&!e.target.closest('a,button')?e:null};
      intro.onpointercancel=()=>{start=null};
      intro.onpointerup=e=>{
        if(!start||e.pointerId!==start.pointerId||e.target.closest('a,button'))return;
        const dx=e.clientX-start.clientX,dy=e.clientY-start.clientY;
        start=null;
        if(Math.abs(dy)<12||Math.abs(dx)>Math.abs(dy))show(dx>45?-1:1);
      };
      document.addEventListener('visibilitychange',cycle,{signal});reduce.addEventListener('change',cycle,{signal});
      for(const el of [drawer,search])el.addEventListener('close',cycle,{signal});
      const watch='IntersectionObserver'in window?new IntersectionObserver(cycle):null;
      watch?.observe(intro);
      signal.addEventListener('abort',()=>{clearTimeout(timer);watch?.disconnect()});
    }
    const brand=button(intro,'brand','Zu den Projekten',()=>go('#start'));brand.textContent='¬ ATELIER LOMANN';
    const ds=anchor(intro,'dimensional','',dimensional);still(ds,'assets/ui/ds.svg','Dimensional Service',true);
    button(intro,'down','Weiter',()=>go('#start'));
    menuButton(intro,'floating');
  }
  function go(selector,instant=false){
    const behavior=instant||reduce.matches?'instant':'smooth';
    const intro=$('main>.intro');
    if(selector==='#start'&&intro){
      // Leave the lead's top margin visible after the first screen.
      scrollTo({top:intro.offsetTop+intro.offsetHeight+1,behavior});
    }else if(selector==='#nav'&&$('.overview')){
      const area=$('.overview');
      const top=area.offsetTop-$('#nav').offsetHeight-parseFloat(getComputedStyle(area).marginTop);
      scrollTo({top,behavior});
    }else $(selector)?.scrollIntoView({behavior});
  }
  function lead(){
    const entry=add(mount,'section','lead');entry.id='start';
    const text=add(entry,'h1','','Büro für ');
    ['Produktdesign','Grafikdesign','Szenografie'].forEach((title,i)=>{
      const t=data.tags[i];const a=anchor(text,'',title,tagLink(t));a.style.setProperty('--color',color(t));
      if(!i){text.append(' +');add(text,'br')}else if(i===1)text.append(' + ');
    });
    const compact=add(entry,'div','phone-types');
    data.tags.forEach(t=>{
      const a=anchor(compact,'category',t,tagLink(t));
      a.style.setProperty('--icon','url(assets/ui/'+icon(t)+'.svg)');
      a.style.setProperty('--color',color(t));
    });
  }

  const cover=p=>p.image||p.gallery?.find(f=>!isMovie(f))?.src||p.hero||
    p.gallery?.map(moviePoster).find(Boolean);
  const projectURL=p=>'?project='+encodeURIComponent(p.id);
  function tile(parent,p,i){
    const a=anchor(parent,'tile','',projectURL(p));a.setAttribute('aria-label',p.title);
    const isOverview=parent.classList.contains('overview');
    if(isOverview){
      // The original uses the last selected category for multi-category mobile covers.
      const arrow={Produkt:'product',Grafik:'graphic',Szenografie:'scenography'}[p.tags.at(-1)]||'product';
      a.style.setProperty('--mobile-arrow','url(assets/ui/'+arrow+'-mobile.svg)');
    }
    const im=add(a,'img');im.alt='';im.draggable=false;im.decoding='async';
    if(i>=3)im.loading='lazy';
    if(p.coverSet&&p.coverSet.original===p.image){
      im.sizes=isOverview?'(max-width:820px) 100vw, 45vw':
        '(max-width:820px) 50vw, '+(parent.classList.contains('category-grid')?'33.333vw':'25vw');
      im.srcset=[224,512,768].filter(w=>p.coverSet[w]).map(w=>p.coverSet[w]+' '+w+'w').join(', ');
    }
    if(im.srcset&&p.coverSet.originalWidth>768)im.srcset+=', '+p.image+' '+p.coverSet.originalWidth+'w';
    im.src=cover(p)||'';
    add(a,'span','caption',p.title);
    if(p.animation){
      let m,timer;
      a.onpointerenter=e=>{
        if(reduce.matches||e.pointerType==='touch')return;
        timer=setTimeout(()=>{
          if(!a.isConnected)return;
          if(isMovie({src:p.animation})){
            m=add(a,'video','hover');m.autoplay=m.muted=m.defaultMuted=m.playsInline=m.loop=true;m.src=p.animation;
          }else m=still(a,p.animation,'',true);
        },55);
      };
      a.onpointerleave=()=>{clearTimeout(timer);m?.remove()};
    }
    return a;
  }
  function overview(){
    hero();lead();nav(mount);
    const area=add(mount,'section','overview');
    // A row uses the original eight-column grid. Reordering fills these slots.
    const slots=[[1,3],[4,4],[3,4],[2,4],[6,3],[1,3],[4,4],[3,4],[7,2],[2,3],[5,4],[2,2],[4,4],[3,2],[5,4],[2,4],[6,3]];
    projects.forEach((p,i)=>{
      const a=tile(area,p,i),[x,span]=slots[i%slots.length];
      a.style.gridColumn=x+' / span '+span;
      a.style.setProperty('--sequence',p.mobileOrder??i);
    });
    footer(mount,true);
  }
  function gridView(){
    if(tag)mount.style.setProperty('--accent',color(tag));
    nav(mount);
    if(tag){
      const bar=add(mount,'div','strip');
      const clear=anchor(bar,'nav-link',tag+(tag==='Szenografie'?'':' Design'),base);
      clear.setAttribute('aria-label',tag+' · Zurück zu allen Projekten');
      add(clear,'span','reset-tag').setAttribute('aria-hidden','true');
    }
    const list=add(mount,'section',tag?'grid category-grid':'grid');
    projects.filter(p=>!tag||p.tags.includes(tag)).sort((a,b)=>(a.gridOrder??-1)-(b.gridOrder??-1)).forEach((p,i)=>tile(list,p,i));
  }
  function index(saved){
    nav(mount);
    const list=add(mount,'section','directory'),peek=add(list,'div','peek');
    const ordered=projects.slice().sort((a,b)=>(a.indexOrder??-1)-(b.indexOrder??-1));
    const initial=ordered.find(p=>p.id==='davoser')||ordered[0];
    // The opening photograph belongs to the scrolling list. Keep it mounted
    // beneath the fixed preview so leaving a row never changes its crop.
    const opening=still(peek,null,'',true),frame=add(peek,'div','rollover');
    opening.className='index-cover';
    let pending;
    function display(p,restoring=false){
      if(!p||mobile.matches||pending===p)return;
      pending=p;
      const im=new Image();im.alt='';im.decoding='async';im.dataset.project=p.id;
      im.src=cover(p);
      if(restoring){frame.append(im);frame.classList.add('shown')}
      else swapImage(frame,im,()=>frame.classList.add('shown'));
    }
    const reset=()=>{
      pending=null;frame.pendingImage=null;
      frame.classList.remove('shown');
      if(!mobile.matches&&initial&&!opening.src)opening.src=cover(initial);
    };
    frame.ontransitionend=()=>{if(!pending)frame.replaceChildren()};
    const selected=ordered.find(p=>projectURL(p)===saved?.href);
    reset();if(selected)display(selected,true);
    list.onpointerleave=reset;
    list.onfocusout=e=>{if(!list.contains(e.relatedTarget))reset()};
    mobile.addEventListener('change',reset,{signal:scene.signal});
    ordered.forEach(p=>{
      const a=anchor(list,'nav-link','',projectURL(p));
      add(a,'span','',p.title);
      a.title=p.title;
      a.onpointerenter=e=>{if(e.pointerType!=='touch')display(p)};
      a.onpointerleave=e=>{if(!e.relatedTarget?.closest?.('.directory .nav-link'))reset()};
      a.onfocus=()=>display(p);
    });
  }
  function person(group,block){
    const b=add(group,'section','member');
    still(b,block.image,block.title);add(b,'h3','',block.title);
    for(const s of (block.text||'').split('\n')){
      const line=add(b,'div'),v=s.replace(/^\([ET]\)\s*/,'');
      if(v.includes('@'))anchor(line,'',s,'mailto:'+v);
      else if(s.includes('(T)'))anchor(line,'',s,'tel:'+v.replace('(0)','').replace(/[^+\d]/g,''));
      else line.append(s);
    }
  }
  function info(){
    nav(mount,page);
    const area=add(mount,'article','info '+page);
    let group;
    for(const block of data.pages[page]){
      if(block.type==='member'){group??=add(area,'div','team');person(group,block);continue}
      const section=add(area,'section',block.type);
      if(block.title){
        const h=add(section,'h2','',block.title);
        if(block.tag)h.style.setProperty('--color',color(block.tag));
      }
      if(block.text)add(section,'p','',block.text);
      if(block.image)still(section,block.image,block.title||'Atelier Lomann');
      if(block.tag)anchor(section,'nav-link',block.linkText||block.tag,tagLink(block.tag));
    }
    footer(mount);
  }
  function casePage(p){
    const hero=add(mount,'header','case');
    const heroArt=add(hero,'picture','hero-art');
    const poster=p.hero||cover(p);
    const variant=p.id==='seria-grischuna'&&p.hero==='assets/images/af0a68b45b094677.png'&&
      data.pages.home[0]?.image==='assets/images/c1b9ff81ad1176e5.png'?data.pages.home[0].mobileImage:null;
    if(variant){const source=add(heroArt,'source');source.media=mobile.media;source.srcset=variant}
    still(heroArt,poster,p.title,true);
    const onward=()=>go(mobile.matches?'#story':'#gallery');
    button(hero,'down','Weiter',onward);
    heroArt.onclick=onward;
    const back=anchor(hero,'back','',base);back.setAttribute('aria-label','Zurück zu den Projekten');
    back.onclick=e=>{
      if(plain(e)&&history.state?.fromCollection){e.preventDefault();history.back()}
    };
    menuButton(hero,'floating');
    const story=add(hero,'div','story');story.id='story';
    add(story,'h1','',p.heading||p.title);
    if(p.symbol){
      const symbol=still(story,p.symbol,'',true);
      symbol.style.setProperty('--symbol-width',(p.symbolWidth||200)/550*100+'%');
      const phone=window.LomannPhone?.symbol(p)??p.mobileSymbolWidth;
      if(phone>=20&&phone<=100)symbol.style.setProperty('--mobile-symbol-width',phone+'%');
    }
    const desc=add(story,'div','description');if(p.description)add(desc,'p','',p.description);
    if(['seria-grischuna','tonverein'].includes(p.id))desc.classList.add('narrow');
    const dl=add(desc,'dl');
    for(const row of p.credits||[]){
      if(!row.value)continue;
      add(dl,'dt','',row.label);
      const value=add(dl,'dd');
      String(row.value).split(/(•)/).forEach((part,i,parts)=>{
        const category=part==='•'&&data.tags.find(t=>parts[i+1]?.trim().toLowerCase()===t.toLowerCase());
        if(category)add(value,'span','credit-dot','•').style.setProperty('--color',color(category));
        else value.append(part);
      });
    }
    const gallery=add(mount,'article','gallery');gallery.id='gallery';
    let row,index,edge;
    const frames=(p.gallery||[]).filter(f=>f.src);
    const slots=window.LomannPhone?.layout(frames)??frames.map((f,index)=>({
      index,size:(f.mobileLayout?f.mobileLayout==='full':f.width>.86)?'f':'',gap:25
    }));
    const phoneFrames=slots.map(({index})=>frames[index]);
    const placements=slots.reduce((map,s,order)=>map.set(s.index,{...s,order}),new Map());
    frames.forEach((f,i)=>{
      const seq=f.row??'auto'+i;
      if(seq!==index){row=add(gallery,'div','spread columns');edge=0;index=seq}
      const w=f.width||1,x=f.x||0;
      const cell=add(row,'figure',isMovie(f)?'clip':'plate');
      cell.style.setProperty('--w',w*100+'%');cell.style.setProperty('--gap',(x-edge)*100+'%');
      if(f.offsetY)cell.style.setProperty('--offset',f.offsetY*100+'vw');
      // The original 1280 px layout uses 60 px gutters and eight columns.
      // Half-column starts allow centred groups. Keep arbitrary CMS coordinates intact.
      const start=(x*1280-60)/76.25,span=(w*1280+60)/76.25;
      if(start>=0&&Number.isInteger(start)&&Number.isInteger(span)&&span>0&&start+span<=16){
        cell.style.gridColumn=(start+1)+' / span '+span;
        if(f.offsetY)cell.style.setProperty('--rise',f.offsetY/w*100+'%');
      }else row.classList.remove('columns');
      edge=x+w;
      if(f.ratio)cell.style.aspectRatio=String(f.ratio);
      const slot=placements.get(i);
      cell.style.setProperty('--phone-order',slot.order);
      if(!slot.order||slot.gap!==25)cell.style.setProperty('--phone-gap',slot.order?slot.gap+'px':'0px');
      if(slot.size==='f')cell.classList.add('bleed');
      if(slot.size==='c')cell.classList.add('half');
      if(slot.size==='left'||slot.size==='right')cell.classList.add('pair',slot.size);
      if(isMovie(f))media(cell,f);
      else{
        const b=button(cell,'','Bild '+(i+1)+' vergrössern',()=>mobile.matches?viewPhoto(phoneFrames,slot.order,p.title):viewPhoto(frames,i,p.title));
        still(b,f.src,f.alt||p.title);
      }
    });
    if(p.external){
      const url=p.id==='dimensional-service'?dimensional:p.external;
      anchor(gallery,'external nav-link','Seite besuchen\n'+p.external.replace(/^https?:\/\/(www\.)?/,'').replace(/\/$/,''),url);
    }
    const more=add(mount,'aside','related');
    anchor(more,'','Weitere Projekte',base);
    const track=add(more,'div','strip-images');
    const pos=projects.indexOf(p);
    for(let i=1;i<=Math.min(projects.length-1,5);i++)tile(track,projects[(pos+i)%projects.length],i+4);
  }
  function viewPhoto(frames,current,title){
    const photos=frames.filter(f=>!isMovie(f));
    const stage=$('.stage',zoom);
    let idx=photos.indexOf(frames[current]),startX;
    function show(step=0){
      idx=(idx+step+photos.length)%photos.length;
      const f=photos[idx];
      if(!step)stage.replaceChildren();
      const pic=new Image();pic.alt=f.alt||title;pic.decoding='async';pic.src=f.src;
      swapImage(stage,pic,()=>$('output',zoom).textContent=(idx+1)+' / '+photos.length);
    }
    $('.next',zoom).onclick=()=>show(1);$('.prev',zoom).onclick=()=>show(-1);
    zoom.onkeydown=e=>{if(e.key==='ArrowLeft')show(-1);if(e.key==='ArrowRight')show(1)};
    stage.onpointerdown=e=>{startX=e.button?null:e.clientX};
    stage.onpointercancel=()=>{startX=null};
    stage.onpointerup=e=>{
      if(startX==null)return;
      const dx=e.clientX-startX;startX=null;
      if(Math.abs(dx)>40)show(dx>0?-1:1);else if(Math.abs(dx)<12)dismiss(zoom);
    };
    show();openDialog(zoom);
  }
  function find(){
    const input=$('input',search),results=$('#results'),clear=$('.clear',search),tags=$('.search-tags',search);
    const clean=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
      .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const index=projects.map(p=>({
      p,title:clean(p.title),
      text:clean([p.title,p.heading,p.year,...p.tags,p.description,...(p.credits||[]).map(c=>c.value)].join(' '))
    }));
    let category='';
    const buttons=data.tags.map(t=>{
      const b=button(tags,'',t,()=>{category=category===t?'':t;update()});
      b.style.setProperty('--color',color(t));b.textContent=t;
      return b;
    });
    function update(){
      const q=clean(input.value),words=q.split(' ');
      const matches=index.filter(({p,text})=>(!category||p.tags.includes(category))&&words.every(w=>text.includes(w)));
      const rank=({title})=>title===q?-2:title.startsWith(q)?-1:words.filter(w=>!title.includes(w)).length;
      if(q)matches.sort((a,b)=>rank(a)-rank(b));
      buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===category)));
      clear.hidden=!input.value&&!category;
      $('.count',search).textContent=matches.length+(matches.length===1?' Projekt':' Projekte');
      results.replaceChildren();results.scrollTop=0;
      for(const [i,{p}] of matches.entries()){
        const link=tile(results,p,i);
        if(p.year)add($('.caption',link),'span','year',p.year);
      }
      if(!matches.length){
        const empty=add(results,'p','empty','Keine Projekte gefunden. ');
        const reset=button(empty,'','Suche zurücksetzen',()=>clear.click());
        reset.textContent='Suche zurücksetzen';
      }
    }
    input.oninput=update;
    clear.onclick=()=>{category='';input.value='';update();input.focus()};
    searchState=()=>({term:input.value,category,top:results.scrollTop});
    openSearch=state=>{
      if(drawer.open)dismiss(drawer);
      category=state?.category||'';input.value=state?.term||'';
      update();openDialog(search,!state);
      input.focus({preventScroll:true});
      if(state)results.scrollTop=state.top;
    };
    search.addEventListener('close',()=>{if(!search.open)results.replaceChildren()});
    $('form',search).onsubmit=e=>{e.preventDefault();$('.tile',results)?.click()};
    search.onkeydown=e=>{
      if(e.isComposing||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
      if(e.key==='Escape'){e.preventDefault();dismiss(search);return}
      if(!e.key.startsWith('Arrow'))return;
      const links=[...results.querySelectorAll('.tile')];
      const i=links.indexOf(e.target);
      if(e.target===input){
        if(e.key!=='ArrowDown'||!links.length)return;
        e.preventDefault();links[0].focus();return;
      }
      if(i<0)return;
      const columns=getComputedStyle(results).gridTemplateColumns.split(' ').length;
      const n=i+({ArrowUp:-columns,ArrowDown:columns,ArrowLeft:-1,ArrowRight:1})[e.key];
      e.preventDefault();
      if(n<0)input.focus();else links[n]?.focus();
    };
    document.addEventListener('keydown',e=>{
      if(e.defaultPrevented||e.repeat||e.isComposing||e.altKey||e.shiftKey||zoom.open)return;
      const shortcut=(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k';
      if(!shortcut&&(e.key!=='/'||e.metaKey||e.ctrlKey||e.target.matches?.('input,textarea,[contenteditable]')))return;
      e.preventDefault();
      if(search.open){input.focus();input.select()}else openSearch();
    });
  }

  // Keep one data set and one history entry per visited view. Each view owns
  // its observers, carousel and media, so a departed page can never keep playing.
  function render(saved){
    scene.abort();scene=new AbortController();
    for(const el of [drawer,search,zoom]){
      el.leaving?.cancel();el.leaving=null;
      if(el.open)el.close();
    }
    observer?.disconnect();
    for(const v of videos.keys()){v.pause();v.removeAttribute('src');v.load()}
    videos.clear();
    mount.replaceChildren();mount.style.removeProperty('--accent');
    const query=new URLSearchParams(location.search);
    view=query.get('view');tag=query.get('tag');page=query.get('page');
    selection=projects.find(p=>p.id===query.get('project'));
    document.title='ATELIER LOMANN · '+(selection?.title||tag||page||view||'Projekte');
    choices();
    if(selection)casePage(selection);
    else if(['about','services'].includes(page))info();
    else if(view==='index')index(saved);
    else if(view==='grid'||tag)gridView();
    else overview();
    window.updateMetadata?.(data);
  }
  const visits=new Map();
  let step=history.state?.step||0,transition,arrival;
  function snapshot(link){
    return {
      y:scrollY,strip:$('.strip-images')?.scrollLeft,search:search.open?searchState():null,
      href:link?.getAttribute('href'),top:link?.getBoundingClientRect().top
    };
  }
  function restore(saved,initial=false){
    const hash=location.hash==='#nav'&&mobile.matches?'#start':location.hash;
    if(saved?.strip&&$('.strip-images'))$('.strip-images').scrollLeft=saved.strip;
    if(saved?.search)openSearch(saved.search);
    const root=search.open?search:mount;
    const link=saved?.href&&[...root.querySelectorAll('a[href]')].find(el=>el.getAttribute('href')===saved.href);
    if(saved){
      const y=!search.open&&link?.matches('.tile,.directory a')&&link.offsetWidth?
        scrollY+link.getBoundingClientRect().top-saved.top:saved.y;
      scrollTo({top:y,behavior:'instant'});
    }else if(['#nav','#start','#top','#story'].includes(hash)){
      go(hash,true);
    }else if(!initial)scrollTo({top:0,behavior:'instant'});
    if(!initial)(link||(!search.open&&mount))?.focus?.({preventScroll:true});
  }
  function visibleArt(id){
    if(!id||drawer.open)return;
    const root=search.open?search:mount;
    const preview=$('.rollover.shown img:last-child',root);
    const art=selection?.id===id&&!search.open?$('.hero-art img',mount):
      preview?.dataset.project===id?preview:
        [...root.querySelectorAll('.tile')].find(a=>a.getAttribute('href')===projectURL({id}))?.querySelector('img');
    const r=art?.getBoundingClientRect();
    return r&&r.width&&r.top<innerHeight&&r.bottom>0&&r.left<innerWidth&&r.right>0?art:null;
  }
  function navigate(saved,reverse){
    transition?.cancel();
    arrival?.cancel();
    const update=()=>{
      render(saved);restore(saved);
    };
    if(reduce.matches||!document.startViewTransition){
      update();
      // Transforming the whole page also moves fixed controls and photos.
      arrival=motion(mount,[{opacity:.72},{opacity:1}],155,'ease-out');
      return;
    }
    const query=new URLSearchParams(location.search);
    const id=query.get('project'),project=id||selection?.id;
    const from=visibleArt(project);
    // A cover and a project opening are usually different photographs. Only
    // the index preview and project share the same right-hand image slot.
    const shared=from&&!mobile.matches&&!search.open&&!saved?.search&&Math.abs(from.getBoundingClientRect().top)<2&&
      (from.closest('.rollover')||(!id&&query.get('view')==='index'&&
        saved?.href===projectURL(selection)&&from.closest('.hero-art')));
    const html=document.documentElement;
    html.classList.toggle('returning',reverse);
    if(shared)from.style.viewTransitionName='artwork';
    let to,active;
    const release=()=>{
      if(from)from.style.removeProperty('view-transition-name');
      if(to)to.style.removeProperty('view-transition-name');
      html.classList.remove('returning');
      transition=null;
    };
    const session=transition={cancel(){release();active.skipTransition()}};
    active=document.startViewTransition(async()=>{
      if(transition!==session)return;
      update();
      const image=visibleArt(project)||$('.rollover',mount)?.pendingImage||$('.index-cover',mount);
      if(!image)return;
      image.loading='eager';
      if(image.decode)await Promise.race([image.decode().catch(()=>{}),new Promise(done=>setTimeout(done,135))]);
      if(transition!==session||!shared)return;
      to=visibleArt(project);
      if(to)to.style.viewTransitionName='artwork';
    });
    // A quick second click or Back can skip the capture. Its older callbacks
    // must not clean up the more recent page or force a document reload.
    active.ready?.catch(()=>{});
    active.finished.then(()=>{if(transition===session)release()},err=>{
      if(transition===session){release();console.error(err)}
    });
  }
  function routes(){
    history.scrollRestoration='manual';
    document.addEventListener('click',e=>{
      if(e.defaultPrevented||!plain(e))return;
      const a=e.target.closest('a[href]');
      if(!a||a.origin!==location.origin||a.pathname!==location.pathname||a.target||a.hasAttribute('download'))return;
      e.preventDefault();
      if(a.search===location.search){
        if(drawer.open)dismiss(drawer);
        if(search.open)dismiss(search);
        if(['#nav','#top','#start','#story'].includes(a.hash))go(a.hash==='#nav'&&mobile.matches?'#start':a.hash);
        else scrollTo({top:0,behavior:reduce.matches?'instant':'smooth'});
        return;
      }
      const saved=snapshot(a);
      visits.set(step,saved);
      history.replaceState({...history.state,step,saved},'');
      history.pushState({step:++step,fromCollection:true},'',a.href);
      visits.delete(step);
      navigate(null,false);
    });
    window.addEventListener('popstate',e=>{
      visits.set(step,snapshot(document.activeElement?.closest('a[href]')));
      const before=step;
      step=e.state?.step||0;
      navigate(visits.get(step)||e.state?.saved,step<before);
    });
  }
  async function run(){
    data=demo&&await window.AtelierPreview?.load();
    if(!data){
      const response=await fetch(demo?'content/site.json':'content/index.php',{cache:'no-cache'});
      if(!response.ok)throw Error('Site unavailable');
      data=await response.json();
    }
    projects=data.projects.filter(p=>p.inGrid!==false);
    find();routes();render(history.state?.saved);restore(history.state?.saved,true);
  }
  if($('.server-content')&&!$('#seo-routes'))return;
  run().catch(err=>{console.error(err);if($('.server-content'))return;add(mount,'p','error','Die Seite konnte nicht geladen werden.');anchor(mount,'','Neu laden',location.href)});
})();
