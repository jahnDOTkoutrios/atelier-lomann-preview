// The original phone galleries were composed separately from the desktop rows.
// Slot numbers refer to the desktop sequence. f = full, p = pair, c = centred half.
// /n is the gap above a row in pixels. Unmarked slots use the regular 25px inset.
(() => {
  'use strict';
  const originals=[
    {symbol:'b707fc2b', large:false, assets:'93d6fd60 1ff6a82e 4e4fa29e ae656fef 7a3b5107 8e2de16d 0340cc2a 12bcacae 70e7296f d94c69b5 d3919a3a 16cf48ef',
     slots:'1 2f 5 4/60 6f/60 3 7f 8 10f 11 12 9'},
    {symbol:'d2c8d4c8', large:true, assets:'5e436d35 881ca05d b5fa6f6a e5c2dadc ca3c2a75 0ab55488 ea56f47f',
     slots:'1 2f 3 4p 5p 6f 7'},
    {symbol:'21bfe979', large:false, assets:'9c6ad541 3262e86f db75bb7c a6f050f3 v v 8d5f083d 18c983cd b1e81419',
     slots:'1 2 5 4/60 6/60 7p 8p 9c 3'},
    {symbol:'d1e61051', large:false, assets:'8a05c5e9 63e0259b c5b1c780 6e8f2cb0 v 07e5f703 e85e7ef1 bc6eca99 v 07acb1a6 79dcc3b4 v v',
     slots:'2f 1/86 10 3 5 4 6 7p 8p 9f 11f 12f 13f/0'},
    {symbol:'874a8067', large:false, assets:'v cbdb6a3f 7d383489 d925da4f ffa11cae 25c9680c v',
     slots:'1 2f 3 7 5f 6 4'},
    {symbol:'dc0d6b8c', large:false, assets:'30c0a7a7 74ed587f 6068a0e2 915c7f77 aaa17832',
     slots:'1 3f 2 4f 5'},
    {symbol:'0a257f32', large:true, assets:'821b165a 2cfc169c 5a95f383 463f74fe',
     slots:'1 2f 3 4'},
    {symbol:'ef6fdba9', large:false, assets:'f587872c 70013989 01101052 v 496abe8f 12016a03 781e1005 ffb80ffd 61750ae1 fb5a3e2b',
     slots:'3 4/86 1 6f 5 2 7f 8/120 9p/120 10p'},
    {symbol:'822dd7d4', large:false, assets:'b50add3c f12501e7 fb643d56 0a75f3a0 e1329fbd bfe4eefc cb417c40 eb4de5da',
     slots:'1 3f 2 4f 5 6 7f 8'},
    {symbol:'3c3cd524', large:false, assets:'c840dcfe 8921c8f0 0b760636 d5901fe1 9526ec69 892c7055 fb8a0189',
     slots:'1f 2 3 4 5 6f 7f'},
    {symbol:'c593efb7', large:false, assets:'8cb4aaee 544347ef 8b98d059 v 99752e85 2efdbf4d 83fcf095 c339496b caf1b319 v 289e1c3b 4c4a72ad v f8030cd6 d83e6de2 e081dc21 v 7c1d1f56 e3c154bb 5c625706',
     slots:'1 3/60 2/60 4f 5f/0 6 7 8 11 12 13 19 20f 14 18f 16 9 17f 15 10f'},
    {symbol:'c716b620', large:false, assets:'ddfb6c95 41cb6f69 31b36ca6 3dd9a3d7 64a986bd ce2e7a2a',
     slots:'1 2 3f 4 5f 6'},
    {symbol:'d3adecda', large:false, assets:'40a9dd93 fe8e7805 42206f32 702e381d adefb9ac 178ef7fe c8d4364c 49ba5d84 ab43ebb5 821b165a e112af93 3ae6a3da 7528eec1 2a735bfb 8da2da04 d05247e4 bf58f117 ab73f5cd acd28a4e f79a3588',
     slots:'1 2 3 4f 8 5 6 7 10f 11 12 13 14 15 16f 17 18 9 19f 20'},
    {symbol:'01a2fb23', large:false, assets:'8c06a2d5 ef2306a6 11ff7a92 292c0552 89bbb0d4',
     slots:'1 2/60 3 4 5'},
    {symbol:'44c51932', large:false, assets:'43425ab8 c937ebb8 aae0f625 6996c195 bcccfa96 ee2a528e f9dd49a1 3f412482 c7395b8f f565b000 39555ac9 2dd34ace 700b97fc',
     slots:'1 4 5f 6/100 7/100 8 2f 10 9f 3 12 13 11'},
    {symbol:'4107ee9f', large:false, assets:'dc49654f 92f0f84f 1545d948 cce59f97 dbd12f97 9ca09abe',
     slots:'1 3f 4 2/50 5f/50 6'},
    {symbol:'73a630fc', large:false, assets:'b02bf9d7 2ad12175 9485cdd0 a30809cf v 72344784 a26b1ee6 22ed8841 c423ac9b v 467688f8',
     slots:'1f 3p/86 4p 2 5 6f 7p 8p 10 11f 9c'}
  ];
  const key=src=>String(src||'').split('/').pop().slice(0,8);
  function symbol(item){
    if(item.mobileSymbolWidth)return item.mobileSymbolWidth;
    const original=originals.find(p=>p.symbol===key(item.symbol));
    if(original)return original.large?100:100*157.5/340;
    return Math.max(42,Math.min(90,(item.symbolWidth||200)/5.5));
  }
  function layout(photos){
    // Never apply imported positions to a rearranged or extended gallery.
    const signature=photos.map(p=>p.video?'v':key(p.src)).join(' ');
    const original=originals.find(p=>p.assets===signature);
    const order=original?original.slots.split(' '):photos.map((p,i)=>String(i+1));
    const slots=order.map(s=>{
      const [,position,type,gap]=/^(\d+)([fpc]?)(?:\/(\d+))?$/.exec(s);
      const index=Number(position)-1,photo=photos[index];
      const auto=original?type:((photo.width??1)>.86?'f':'');
      const size=photo.mobileLayout?(photo.mobileLayout==='full'?'f':''):auto;
      return {index,size,gap:gap==null?25:Number(gap)};
    });
    for(let i=0;i<slots.length;i++){
      const slot=slots[i];
      if(slot.size!=='p')continue;
      // Splitting either side of a pair gives both images their own line.
      if(slots[i+1]?.size!=='p'){slot.size='';continue}
      slot.size='left';
      slots[++i].size='right';
      slots[i].gap=slot.gap;
    }
    return slots;
  }
  window.LomannPhone={layout,symbol};
})();
