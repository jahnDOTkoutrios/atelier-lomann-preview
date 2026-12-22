(() => {
  'use strict';
  const $=(s,p=document)=>p.querySelector(s);
  const mount=$('#site'),drawer=$('#drawer'),search=$('#search'),zoom=$('#lightbox');
  const query=new URLSearchParams(location.search);
  const view=query.get('view'),tag=query.get('tag'),page=query.get('page');
  const mobile=matchMedia('(max-width: 820px)'),reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const demo=document.documentElement.dataset.mode==='preview';
  const dimensional=demo?'../dimensional-service-preview/':'https://dimensional-service.ch/dimensional-service/';
  const studioMail='info@atelier-lomann.ch';
  const base='./#nav';
  const tagLink=t=>'?tag='+encodeURIComponent(t);
  const color=t=>({Produkt:'#8162ff',Grafik:'#97b291',Szenografie:'#ff6262'})[t]||'#000';
  const icon=t=>({Produkt:'product',Grafik:'plus-graphic-new',Szenografie:'scenography'})[t]||'arrow-black';
  let data,projects,selection;
  const videos=new Map();
  // The CMS data arrives after navigation, so native scroll restoration may run
  // while the page is empty. Remember where the outgoing link was on screen.
  document.addEventListener('click',e=>{
    if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    const link=e.target.closest('a[href]');
    if(!link||link.origin!==location.origin||link.pathname!==location.pathname)return;
    if(link.hash==='#nav'&&link.search===location.search){
      e.preventDefault();go(mobile.matches?'#start':'#nav');return;
    }
    const box=link.getBoundingClientRect();
    history.replaceState({...history.state,returnTo:{
      href:link.getAttribute('href'),top:box.top,y:scrollY,width:innerWidth
    }},'');
  });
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
  function motion(el,keyframes,duration=275){
    if(!reduce.matches&&el.animate)return el.animate(keyframes,{duration,easing:'cubic-bezier(.2,.78,.22,1)'});
  }
  const isMovie=f=>f.video||/\.(mov|mp4|webm|m4v)(?:[?#]|$)/i.test(f.src);
  const hasDialog=()=>!!$('dialog[open]');
  const observer='IntersectionObserver' in window?new IntersectionObserver(entries=>{
    for(const e of entries){videos.set(e.target,e.isIntersecting);updateMovie(e.target)}
  },{threshold:.1}):null;
  function updateMovie(v){
    if(!videos.get(v)||document.hidden||hasDialog()||v.manualPause)return v.pause();
    if(!v.src)v.src=v.dataset.url;
    if(reduce.matches||navigator.connection?.saveData){v.controls=true;return}
    v.play().catch(()=>{v.controls=true});
  }
  const syncMovies=()=>videos.forEach((_,v)=>updateMovie(v));
  document.addEventListener('visibilitychange',syncMovies);
  reduce.addEventListener('change',syncMovies);
  function media(container,f){
    if(!isMovie(f))return still(container,f.src,f.alt||'');
    const v=add(container,'video');v.muted=v.loop=v.playsInline=true;
    v.setAttribute('aria-label',f.alt||'Film');v.dataset.url=f.src;v.preload='none';
    v.onclick=()=>{if(!v.controls){v.manualPause=!v.paused;updateMovie(v)}};
    if(observer)observer.observe(v);else{videos.set(v,true);updateMovie(v)}
    return v;
  }
  function openDialog(el){
    el.showModal();syncMovies();
    if(el===drawer)motion(el,[{transform:'translateX(100%)'},{transform:'none'}],370);
    else motion(el,[{opacity:0},{opacity:1}],190);
  }
  for(const el of [drawer,search,zoom]){
    $('.close',el).onclick=()=>el.close();
    el.addEventListener('close',syncMovies);
    el.onclick=e=>{if(e.target===el&&e.clientX<el.getBoundingClientRect().left)el.close()};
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
    menuButton(n);
    if(!$('.floating'))menuButton(p,'floating');
  }
  function choices(){
    const panel=$('#choices');
    const group=add(panel,'nav','categories');
    for(const t of data.tags){
      const a=anchor(group,'category',t,tagLink(t));a.style.setProperty('--icon','url(assets/ui/'+icon(t)+'.svg)');
      a.style.setProperty('--color',color(t));if(t===tag)a.setAttribute('aria-current','page');
    }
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
    panel.onclick=e=>{if(e.target.closest('a'))drawer.close()};
  }
  function footer(p,tools=false){
    const f=add(p,'footer');
    if(tools){
      const actions=add(f,'div','foot-tools');
      anchor(actions,'up','','#top').setAttribute('aria-label','Nach oben');
      button(actions,'magnifier','Suche',()=>openDialog(search));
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
    const slides=data.pages.home.filter(s=>s.image||s.mobileImage);
    if(slides.length){
      let current=0,timer,start;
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
        if(!reduce.matches&&!document.hidden&&scrollY<innerHeight&&!hasDialog()&&slides.length>1)
          timer=setTimeout(()=>show(1),3200);
      };
      function show(delta){
        const i=(current+delta+slides.length)%slides.length, img=load(i);
        clearTimeout(timer);
        const reveal=()=>{
          layers[current].classList.remove('active');current=i;layers[i].classList.add('active');cycle();
        };
        if(img.complete)reveal();else{img.onload=reveal;img.onerror=cycle}
      }
      load(0);cycle();
      intro.onpointerdown=e=>{start=e.clientX};
      intro.onpointerup=e=>{if(e.target.closest('a,button'))return;show(e.clientX-start>45?-1:1)};
      document.addEventListener('visibilitychange',cycle);reduce.addEventListener('change',cycle);
      drawer.addEventListener('close',cycle);
      if('IntersectionObserver'in window)new IntersectionObserver(cycle).observe(intro);
    }
    const brand=button(intro,'brand','Zu den Projekten',()=>go('#start'));brand.textContent='¬ ATELIER LOMANN';
    const ds=anchor(intro,'dimensional','',dimensional);still(ds,'assets/ui/ds.svg','Dimensional Service',true);
    button(intro,'down','Weiter',()=>go('#start'));
    menuButton(intro,'floating');
  }
  function go(selector){
    if(selector==='#nav'&&$('.overview')){
      scrollTo({top:$('.overview').offsetTop-90,behavior:reduce.matches?'auto':'smooth'});
    }else $(selector)?.scrollIntoView({behavior:reduce.matches?'auto':'smooth'});
  }
  function lead(){
    const entry=add(mount,'section','lead');entry.id='start';
    const text=add(entry,'h1','','Büro für ');
    ['Produktdesign','Grafikdesign','Szenografie'].forEach((title,i)=>{
      const t=data.tags[i];const a=anchor(text,'',title,tagLink(t));a.style.setProperty('--color',color(t));
      if(!i){text.append(' +');add(text,'br')}else if(i===1)text.append(' + ');
    });
    const compact=add(entry,'div','phone-types');
    data.tags.forEach(t=>{const a=anchor(compact,'category',t,tagLink(t));a.style.setProperty('--icon','url(assets/ui/'+icon(t)+'.svg)')});
  }

  const cover=p=>p.image||p.gallery?.find(f=>!isMovie(f))?.src||p.hero;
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
          if(isMovie({src:p.animation})){
            m=add(a,'video','hover');m.autoplay=m.muted=m.playsInline=m.loop=true;m.src=p.animation;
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
      anchor(bar,'nav-link',tag+(tag==='Szenografie'?'':' Design'),base);
    }
    const list=add(mount,'section',tag?'grid category-grid':'grid');
    projects.filter(p=>!tag||p.tags.includes(tag)).sort((a,b)=>(a.gridOrder??-1)-(b.gridOrder??-1)).forEach((p,i)=>tile(list,p,i));
  }
  function index(){
    nav(mount);
    const list=add(mount,'section','directory'),frame=add(list,'div','peek');
    const ordered=projects.slice().sort((a,b)=>(a.indexOrder??-1)-(b.indexOrder??-1));
    const initial=ordered.find(p=>p.id==='davoser')||ordered[0];
    let shown,pending;
    function display(p){
      if(!p||mobile.matches||pending===p)return;
      pending=p;
      if(shown===p)return;
      const im=new Image();im.alt='';im.decoding='async';
      im.onload=()=>{
        if(pending!==p||mobile.matches)return;
        const previous=frame.firstElementChild;
        frame.replaceChildren(im);shown=p;
        if(previous){
          frame.prepend(previous);
          const fade=motion(im,[{opacity:0},{opacity:1}],165);
          if(fade)fade.finished.finally(()=>previous.remove());
          else previous.remove();
        }
      };
      im.src=cover(p);
    }
    display(initial);
    mobile.addEventListener('change',()=>{pending=null;display(initial)});
    ordered.forEach(p=>{
      const a=anchor(list,'nav-link',p.title,projectURL(p));
      a.onpointerenter=e=>{if(e.pointerType!=='touch')display(p)};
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
    button(hero,'down','Weiter',()=>go('#story'));
    const back=anchor(hero,'back','',base);back.setAttribute('aria-label','Zurück zu den Projekten');
    back.onclick=e=>{
      if(!e.ctrlKey&&!e.metaKey&&document.referrer.startsWith(new URL('./',location.href).href)&&history.length>1){e.preventDefault();history.back()}
    };
    menuButton(hero,'floating');
    const story=add(hero,'div','story');story.id='story';
    add(story,'h1','',p.heading||p.title);
    if(p.symbol){
      const symbol=still(story,p.symbol,'',true);symbol.style.setProperty('--symbol-width',(p.symbolWidth||200)/550*100+'%');
    }
    const desc=add(story,'div','description');if(p.description)add(desc,'p','',p.description);
    const dl=add(desc,'dl');
    for(const row of p.credits||[]){
      if(!row.value)continue;
      add(dl,'dt','',row.label);add(dl,'dd','',row.value);
    }
    const gallery=add(mount,'article','gallery');
    let row,index,edge;
    const frames=(p.gallery||[]).filter(f=>f.src);
    frames.forEach((f,i)=>{
      const seq=f.row??'auto'+i;
      if(seq!==index){row=add(gallery,'div','spread');edge=0;index=seq}
      const w=f.width||1,x=f.x||0;
      const cell=add(row,'figure',isMovie(f)?'clip':'plate');
      cell.style.setProperty('--w',w*100+'%');cell.style.setProperty('--gap',(x-edge)*100+'%');
      if(f.offsetY)cell.style.setProperty('--offset',f.offsetY*100+'vw');
      edge=x+w;
      if(f.ratio)cell.style.aspectRatio=String(f.ratio);
      if(w>.86)cell.classList.add('bleed');
      if(isMovie(f))media(cell,f);
      else{
        const b=button(cell,'','Bild '+(i+1)+' vergrössern',()=>viewPhoto(frames,i));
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
  function viewPhoto(frames,current){
    const photos=frames.filter(f=>!isMovie(f));
    const stage=$('.stage',zoom);
    let idx=photos.indexOf(frames[current]),startX;
    function show(step=0){
      idx=(idx+step+photos.length)%photos.length;
      const f=photos[idx];stage.replaceChildren();
      const pic=still(stage,f.src,f.alt,true);
      if(step)motion(pic,[{opacity:0,transform:'translateX('+step*24+'px)'},{opacity:1,transform:'none'}]);
      $('output',zoom).textContent=(idx+1)+' / '+photos.length;
    }
    $('.next',zoom).onclick=()=>show(1);$('.prev',zoom).onclick=()=>show(-1);
    zoom.onkeydown=e=>{if(e.key==='ArrowLeft')show(-1);if(e.key==='ArrowRight')show(1)};
    stage.onpointerdown=e=>{startX=e.clientX};
    stage.onpointerup=e=>{if(Math.abs(e.clientX-startX)>40)show(e.clientX>startX?-1:1);else zoom.close()};
    show();openDialog(zoom);
  }
  function find(){
    const box=$('input',search),result=$('#results');
    const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    box.oninput=()=>{
      const term=norm(box.value.trim());result.replaceChildren();
      if(!term)return;
      projects.filter(p=>norm([p.title,p.description,p.year,...p.tags,...p.credits.map(c=>c.value)].join(' ')).includes(term)).forEach((p,i)=>tile(result,p,i));
      if(!result.children.length)add(result,'p','','Keine Ergebnisse');
    };
    $('form',search).onsubmit=e=>e.preventDefault();
    search.onclose=()=>{box.value='';result.replaceChildren()};
  }
  async function run(){
    data=demo&&await window.AtelierPreview?.load();
    if(!data){
      const response=await fetch(demo?'content/site.json':'content/index.php',{cache:'no-cache'});
      if(!response.ok)throw Error('Site unavailable');
      data=await response.json();
    }
    projects=data.projects.filter(p=>p.inGrid!==false);
    selection=projects.find(p=>p.id===query.get('project'));
    document.title='ATELIER LOMANN · '+(selection?.title||tag||page||view||'Projekte');
    choices();find();
    if(selection)casePage(selection);
    else if(['about','services'].includes(page))info();
    else if(view==='index')index();
    else if(view==='grid'||tag)gridView();
    else overview();
    const last=history.state?.returnTo;
    if(last){
      const link=Array.from(mount.querySelectorAll('a[href]')).find(a=>
        a.getAttribute('href')===last.href&&a.offsetWidth);
      const y=link&&last.width===innerWidth&&link.matches('.tile,.directory a')?
        scrollY+link.getBoundingClientRect().top-last.top:last.y;
      scrollTo({top:y,behavior:'instant'});
      history.replaceState({...history.state,returnTo:null},'');
    }else if(['#nav','#top','#start'].includes(location.hash)){
      const target=location.hash==='#nav'&&mobile.matches?'#start':location.hash;
      $(target)?.scrollIntoView();
    }
  }
  run().catch(err=>{console.error(err);add(mount,'p','error','Die Seite konnte nicht geladen werden.');anchor(mount,'','Neu laden',location.href)});
})();
