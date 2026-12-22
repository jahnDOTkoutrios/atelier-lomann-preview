// PHP supplies the canonical routes and share copy for this published edition.
// Keep the active head in sync when the portfolio changes pages in place.
(() => {
  'use strict';
  const lookup=document.getElementById('seo-routes');
  const routes=lookup?JSON.parse(lookup.textContent):null;
  const original=document.getElementById('seo-schema');
  const initial=original?.textContent, initialURL=document.querySelector('link[rel=canonical]')?.href;
  const studio=document.querySelector('meta[name="application-name"]').content;
  const atelier=studio==='Atelier Lomann';
  const attr=(selector,name,value)=>document.head.querySelector(selector)?.setAttribute(name,value);
  window.updateMetadata=site=>{
    const query=new URLSearchParams(location.search);
    const id=query.get('project'),page=query.get('page');
    const project=id&&site.projects.find(p=>p.id===id&&(p.inGrid!==false||p.inVideos)&&!p.hidden&&!p.private&&p.published!==false);
    const key=project?'?project='+encodeURIComponent(id):page?'?page='+page:'';
    const meta=routes?.[key];
    if(!meta){
      // The static, browser-only demo also supports unsaved local project names.
      if(!routes&&document.documentElement.dataset.mode==='preview'){
        const section=project?.title||({about:'About',services:'Services',digital:'Digitale Ausstattung'})[page]
          ||query.get('tag')||({index:'Index',small:'Overview',grid:'Grid',videos:'Videos'})[query.get('view')];
        document.title=section?section+' · '+studio:studio;
      }
      return;
    }
    document.title=meta.title;
    attr('link[rel=canonical]','href',meta.url);
    attr('meta[name=description]','content',meta.description);
    attr('meta[property="og:url"]','content',meta.url);
    attr('meta[property="og:type"]','content',project?'article':'website');
    for(const [k,v] of Object.entries({title:meta.title,description:meta.description,image:meta.image,'image:alt':meta.title})){
      attr('meta[property="og:'+k+'"]','content',v||'');
      attr('meta[name="twitter:'+k+'"]','content',v||'');
    }
    if(original)original.textContent=meta.url===initialURL?initial:JSON.stringify({
      '@context':'https://schema.org','@type':project?'CreativeWork':page==='about'?'AboutPage':'CollectionPage',
      name:meta.title,description:meta.description,url:meta.url,image:meta.image,
      inLanguage:'de-CH',publisher:{'@type':'Organization',name:atelier?'Atelier Lomann':studio}
    });
  };
})();
