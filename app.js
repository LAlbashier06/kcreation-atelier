import {showModel,attachHover,restoreStage} from './model.js?v=showcase-9';
const thumbById=id=>id.startsWith('acc')?'assets/'+id+'-form.webp':'assets/models/'+id+'/01_front.webp';
const outfitAngle=(id,angle)=>'assets/models/'+id+'/'+angle+'.webp';
const $=s=>document.querySelector(s);
const items=await fetch('catalog.json').then(r=>r.json());
let reserved=[],category='Barong',style='All styles',selected;
const categories=['Barong','Formal Wear','Statement & Creative Wear','Accessories'];
const collectionMeta=[
  {value:'Barong',label:'All Barongs',thumb:'classic1'},
  {value:'Modern Barong',label:'Modern Barong',thumb:'modern8'},
  {value:'Classic Barong',label:'Classic Barong',thumb:'classic1'},
  {value:'Formal Wear',label:'Formal Wear',thumb:'formal2'},
  {value:'Statement & Creative Wear',label:'Creative Wear',thumb:'creative2'},
  {value:'Accessories',label:'Accessories',thumb:'acc1'},
];
function countFor(value){
  if(value==='Barong')return items.filter(i=>i[2].endsWith('Barong')).length;
  return items.filter(i=>i[2]===value).length;
}
const rail=$('#collection-rail'),railIndicator=rail?.querySelector('.rail-indicator');
let railTabs=[];
if(rail){
  railTabs=collectionMeta.map(meta=>{
    const tab=document.createElement('button');
    tab.type='button';
    tab.className='rail-tab';
    tab.role='tab';
    tab.dataset.value=meta.value;
    tab.innerHTML='<span class="rail-thumb"><img loading="lazy" alt=""></span><span class="rail-label"></span><span class="rail-count"></span>';
    tab.querySelector('img').src=thumbById(meta.thumb);
    tab.querySelector('.rail-label').textContent=meta.label;
    tab.querySelector('.rail-count').textContent=String(countFor(meta.value));
    tab.onclick=()=>choose(meta.value);
    rail.append(tab);
    return tab;
  });
  rail.addEventListener('keydown',e=>{
    const idx=railTabs.indexOf(document.activeElement);
    if(idx<0)return;
    let next=idx;
    if(e.key==='ArrowRight')next=(idx+1)%railTabs.length;
    else if(e.key==='ArrowLeft')next=(idx-1+railTabs.length)%railTabs.length;
    else if(e.key==='Home')next=0;
    else if(e.key==='End')next=railTabs.length-1;
    else return;
    e.preventDefault();
    railTabs[next].focus();
    choose(railTabs[next].dataset.value);
  });
}
function syncCollectionRail(activeValue,{scroll=false}={}){
  if(!rail||!railIndicator)return;
  let activeTab=null;
  for(const tab of railTabs){
    const on=tab.dataset.value===activeValue;
    tab.setAttribute('aria-selected',String(on));
    tab.tabIndex=on?0:-1;
    if(on)activeTab=tab;
  }
  if(!activeTab)return;
  const move=()=>{
    railIndicator.style.width=activeTab.offsetWidth+'px';
    railIndicator.style.height=activeTab.offsetHeight+'px';
    railIndicator.style.transform=`translate3d(${activeTab.offsetLeft}px,${activeTab.offsetTop}px,0)`;
    railIndicator.classList.add('ready');
  };
  requestAnimationFrame(move);
  if(scroll&&rail.scrollWidth>rail.clientWidth+4){
    activeTab.scrollIntoView({behavior:'smooth',block:'nearest',inline:'center'});
  }
}
if(rail)new ResizeObserver(()=>syncCollectionRail($('#collection-choice').value)).observe(rail);
const DOWN_PAYMENT=500,SECURITY_DEPOSIT=1000,DEPOSIT_QR_SRC='assets/gcash-deposit-qr.png',CONFIRMED_RECIPIENT_NAME='Jocelyn Mata';
const peso=amount=>'₱'+Number(amount).toLocaleString('en-PH');
const catalogById=new Map(items.map(i=>[i[0],i]));
const accessoryItems=items.filter(i=>i[2]==='Accessories');
const selectedAccessories=new Set();
function itemPrice(item){const raw=item?.[6];return typeof raw==='number'&&Number.isFinite(raw)&&raw>0?raw:null}
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function addDays(day,days){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
function nextDay(day){return addDays(day,1)}
function fmtDate(iso){
  if(!iso)return '';
  const d=new Date(iso+'T12:00:00Z');
  const opts={month:'short',day:'numeric',timeZone:'UTC'};
  if(iso.slice(0,4)!==today().slice(0,4))opts.year='numeric';
  return new Intl.DateTimeFormat('en-PH',opts).format(d);
}
function nextFreeFrom(id,fromDay){
  const dates=reserved.filter(b=>b.item===id).sort((a,b)=>a.start.localeCompare(b.start));
  let free=fromDay;
  for(const b of dates)if(b.start<=free&&b.end>=free)free=nextDay(b.end);
  return free;
}
function itemAvailInfo(id,day=today()){
  const all=reserved.filter(b=>b.item===id).sort((a,b)=>a.start.localeCompare(b.start));
  const activeOut=all.find(b=>b.handed_over!==0&&b.start<=day&&b.end>=day)||null;
  const upcoming=all.filter(b=>b.end>=day);
  const nextFree=nextFreeFrom(id,day);
  return {
    activeOut,
    upcoming,
    nextFree,
    conflictFor(start,end){
      if(!start||!end||start>end)return null;
      const hit=all.find(b=>b.start<=end&&b.end>=start);
      if(!hit)return null;
      return {...hit,nextFree:nextFreeFrom(id,hit.start)};
    },
  };
}
function currentStatus(id){
  const info=itemAvailInfo(id);
  if(info.activeOut){
    const isAcc=catalogById.get(id)?.[2]==='Accessories';
    const note=isAcc&&info.activeOut.bundled_with?'Rented now (with outfit)':'Rented now';
    return {state:'out',text:`${note} · Available ${fmtDate(info.nextFree)}`};
  }
  if(info.upcoming.length){
    const u=info.upcoming[0];
    return {state:'reserved',text:`Reserved ${fmtDate(u.start)}–${fmtDate(u.end)} · Other dates open`};
  }
  return {state:'open',text:''};
}
function buttons(el,options,active,cb){el.replaceChildren();for(const text of options){const b=document.createElement('button');b.textContent=text;b.setAttribute('aria-pressed',String(text===active));b.onclick=()=>cb(text);el.append(b)}}
let current=items.find(item=>item[0]==='classic1');
function collectionItems(){
  return items.filter(item=>category==='Barong'?item[2].endsWith('Barong')&&(style==='All styles'||item[2]===style):item[2]===category);
}
function display(item,dir=0){
  current=item;restoreStage();showModel(item,{dir});
}
function choose(value){
  const barongStyle=value==='Modern Barong'||value==='Classic Barong';
  category=barongStyle?'Barong':value;style=barongStyle?value:'All styles';
  display(collectionItems()[0],1);render(true);
}
for(const [id,step] of [['prev-look',-1],['next-look',1]]){
  document.getElementById(id).onclick=()=>{
    const pieces=collectionItems();display(pieces[(pieces.indexOf(current)+step+pieces.length)%pieces.length],step);
  };
}
$('#collection-choice').onchange=e=>choose(e.target.value);
buttons($('#filters'),categories,category,choose);
function createCard(item){
  const [id,name,type,size,desc]=item,card=document.createElement('article');card.className='card';
  const accessory=type==='Accessories';
  card.innerHTML='<div class="surface"><span class="card-light" aria-hidden="true"></span><span class="card-shadow" aria-hidden="true"></span><img loading="lazy"></div><small></small><h3></h3><details class="fabric-notes"><summary></summary><p class="desc"></p></details><p class="meta"></p><p class="avail"></p><div class="links"><button type="button" class="card-btn card-btn--3d"><svg class="card-btn-icon" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="9" cy="9" rx="7" ry="3.2"/><path d="M9 2a7 7 0 0 1 0 14"/><path d="M6.8 11.4 9 12.2l-.4-2.1"/></svg><span>View in 3D</span></button><button type="button" class="card-btn card-btn--photos"><svg class="card-btn-icon" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="3.5" width="13" height="11" rx="1.5"/><circle cx="6.5" cy="7.5" r="1.2"/><path d="m15.5 11.8-3.4-3.3-4.6 4.5"/></svg><span>Photos</span></button><button type="button" class="card-btn card-btn--rent"><span class="rent-label">RENT</span><svg class="rent-arrow rent-fleur" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.4C13.9 4 14.9 6.6 14.5 9.6C14.2 11.7 13.5 13.4 13.1 14.9H10.9C10.5 13.4 9.8 11.7 9.5 9.6C9.1 6.6 10.1 4 12 1.4ZM13.3 14.8C13.9 11.2 15.8 7.5 18.7 7.4C20.5 7.3 21.7 8.7 21.4 10.5C21.1 12.2 19.6 13.1 18.2 12.7C17.4 12.5 17 11.8 17.3 11.1C17.6 10.5 18.4 10.6 18.6 11.1C19.3 11.1 19.6 10.3 19.3 9.7C18.9 9 17.8 9.1 17 10.1C15.9 11.4 15.2 13.1 14.7 14.8ZM10.7 14.8C10.1 11.2 8.2 7.5 5.3 7.4C3.5 7.3 2.3 8.7 2.6 10.5C2.9 12.2 4.4 13.1 5.8 12.7C6.6 12.5 7 11.8 6.7 11.1C6.4 10.5 5.6 10.6 5.4 11.1C4.7 11.1 4.4 10.3 4.7 9.7C5.1 9 6.2 9.1 7 10.1C8.1 11.4 8.8 13.1 9.3 14.8ZM10.9 16.5H13.1C13.4 18.8 13.1 20.9 12 22.6C10.9 20.9 10.6 18.8 10.9 16.5ZM9.6 16.5H10.7C10.4 18.6 9.3 20.4 7.4 20.8C6.6 20.9 6.2 20.2 6.6 19.6C7.7 19.3 8.9 18.1 9.6 16.5ZM14.4 16.5H13.3C13.6 18.6 14.7 20.4 16.6 20.8C17.4 20.9 17.8 20.2 17.4 19.6C16.3 19.3 15.1 18.1 14.4 16.5Z"/><rect x="6.8" y="14.7" width="10.4" height="1.8" rx="0.9"/></svg></button></div>';
  const price=itemPrice(item);
  const sizeLabel=size==='One size'?size:'Size '+size;
  const q=s=>card.querySelector(s);const surface=q('.surface'),cardImg=q('img');cardImg.decoding='async';if('fetchPriority' in cardImg)cardImg.fetchPriority='low';cardImg.src=thumbById(id);cardImg.alt=name;q('small').textContent=type;q('h3').textContent=name;q('summary').textContent=accessory?'Piece details':'Garment details';q('.desc').textContent=desc;q('.meta').textContent=sizeLabel+' · '+(price?peso(price):'Price on request');card.dataset.item=id;updateAvailability(card);
  attachHover(surface,item);
  const [model,photos,rent]=card.querySelectorAll('button');
  model.onclick=()=>{
    if(accessory&&category!=='Accessories'){category='Accessories';style='All styles';render()}
    display(item,1);$('#stage').scrollIntoView({block:'center'});$('#stage').focus({preventScroll:true});
  };
  const openPhotos=()=>{
    $('#photoName').textContent=name;
    const grid=$('#photos');
    grid.replaceChildren();
    grid.classList.add('photos-4up');
    const shots=[];
    if(accessory){
      grid.classList.add('photos-3up');
      shots.push(
        ['assets/'+id+'.webp','Original photo',true],
        [outfitAngle(id,'01_front'),'Studio front',false],
        [outfitAngle(id,'03_back'),'Studio back',false],
      );
    }else{
      grid.classList.remove('photos-3up');
      shots.push(['assets/'+id+'.webp','Original photo',true]);
      if(item[5])shots.push(['assets/'+item[5]+'.webp','Original back',true]);
      shots.push(
        [outfitAngle(id,'01_front'),'Studio front',false],
        [outfitAngle(id,'02_left34'),'Studio 3/4 Left',false],
        [outfitAngle(id,'03_back'),'Studio back',false],
        [outfitAngle(id,'04_right34'),'Studio 3/4 Right',false],
      );
    }
    for(const [src,label,isOriginal] of shots){
      const fig=document.createElement('figure');
      fig.className='photo-card'+(isOriginal?' photo-card--original':'');
      const btn=document.createElement('button');
      btn.type='button';
      btn.className='photo-zoom-trigger';
      btn.setAttribute('aria-label',`View ${name} — ${label}`);
      const im=new Image();
      im.src=src;im.alt=name+' - '+label;im.decoding='async';
      btn.append(im);
      btn.onclick=()=>openPhotoZoom(src,name,label);
      const caption=document.createElement('figcaption');
      caption.textContent=label;
      fig.append(btn,caption);
      grid.append(fig);
    }
    $('#detail').showModal();
  };
  photos.onclick=openPhotos;
  surface.setAttribute('role','button');
  surface.tabIndex=0;
  surface.setAttribute('aria-label','View photos of '+name);
  surface.onclick=()=>{
    if(Date.now()<Number(surface.dataset.skipClickUntil||0))return;
    restoreStage();
    openPhotos();
  };
  surface.onkeydown=e=>{
    if(e.key==='Enter'||e.key===' '){
      e.preventDefault();
      restoreStage();
      openPhotos();
    }
  };
  rent.onclick=()=>openBooking(item);
  return card;
}
function render(animate=false){
  restoreStage();
  for(const b of $('#filters').children)b.setAttribute('aria-pressed',String(b.textContent===category));
  const headingName=category==='Statement & Creative Wear'?'Creative Wear':category;
  $('#collection-name').textContent=headingName+',';
  $('#collection-heading').classList.toggle('wide-title',category!=='Barong'&&category!=='Accessories');
  const activeSelection=style==='All styles'?category:style;
  $('#collection-choice').value=activeSelection;
  syncCollectionRail(activeSelection,{scroll:animate});
  const activeItems=collectionItems();
  const summaryEl=$('#collection-summary');
  if(summaryEl){
    const label=collectionMeta.find(m=>m.value===activeSelection)?.label??activeSelection;
    summaryEl.textContent=`Showing ${activeItems.length} ${activeItems.length===1?'piece':'pieces'} · ${label}`;
  }
  $('#cards').replaceChildren();
  activeItems.forEach((item,idx)=>{
    const card=createCard(item);
    if(animate){card.classList.add('card-enter');card.style.setProperty('--card-i',String(idx))}
    $('#cards').append(card);
  });
  const accessoriesSection=$('#accessories'),accessoriesGrid=$('#accessories-cards');
  if(accessoriesSection&&accessoriesGrid){
    accessoriesSection.hidden=category==='Accessories';
    accessoriesGrid.replaceChildren();
    if(!accessoriesSection.hidden){
      for(const item of items.filter(entry=>entry[2]==='Accessories'))accessoriesGrid.append(createCard(item));
    }
  }
}
document.querySelector('a[href="#accessories"]')?.addEventListener('click',event=>{
  if($('#accessories')?.hidden){
    event.preventDefault();
    $('#wardrobe').scrollIntoView({behavior:'smooth'});
  }
});
function updateBookingSummary(item){
  const price=itemPrice(item);
  $('#summary-rental-price').textContent=price?peso(price):'Price on request';
  $('#summary-down-payment').textContent=peso(DOWN_PAYMENT);
  $('#summary-deposit').textContent=peso(SECURITY_DEPOSIT);
  $('#summary-balance').textContent=price?peso(Math.max(0,price-DOWN_PAYMENT)):'Uncalculated until rental price is confirmed';
  const accRow=$('#summary-accessories-row'),accDd=$('#summary-accessories');
  if(accRow&&accDd){
    const names=[...selectedAccessories].map(id=>catalogById.get(id)?.[1]||id);
    if(names.length){
      const suffix=item?.[2]==='Accessories'?' (added to request)':' (included, subject to Kian’s confirmation)';
      accDd.textContent=names.join(', ')+suffix;
      accRow.hidden=false;
    }else{
      accRow.hidden=true;
      accDd.textContent='';
    }
  }
}
function renderAccessoryPicker(){
  const sec=$('#acc-picker-section'),grid=$('#acc-picker-grid'),title=$('#acc-picker-title'),note=$('#acc-picker-note'),countEl=$('#acc-picker-count');
  if(!sec||!grid||!selected)return;
  const isAccessory=selected[2]==='Accessories';
  const f=$('#booking'),start=f.start.value,end=f.end.value;
  title.textContent=isAccessory?'Add more accessories':'Match with accessories';
  note.textContent=isAccessory
    ?'Optional. Leave unchecked to rent this piece on its own, or add other available accessories to the same request.'
    :'Optional. Included with your outfit rental (subject to Kian’s confirmation). Kian can also adjust or recommend compatible accessories for your look.';
  const list=accessoryItems.filter(a=>a[0]!==selected[0]);
  grid.replaceChildren();
  for(const acc of list){
    const [accId,accName]=acc;
    const info=itemAvailInfo(accId);
    const conflict=info.conflictFor(start,end);
    if(conflict)selectedAccessories.delete(accId);
    const checked=selectedAccessories.has(accId);
    const label=document.createElement('label');
    label.className='acc-tile'+(checked?' is-checked':'')+(conflict?' is-conflict':'');
    let statusText='Available',tone='open';
    if(conflict){
      statusText=`Booked ${fmtDate(conflict.start)}–${fmtDate(conflict.end)} · Avail. ${fmtDate(conflict.nextFree)}`;
      tone='conflict';
    }else if(info.activeOut){
      statusText=start&&end&&start<=end
        ?'Rented now · Open for your dates'
        :`Rented now · Avail. ${fmtDate(info.nextFree)}`;
      tone='out';
    }else if(info.upcoming.length){
      const u=info.upcoming[0];
      statusText=start&&end&&start<=end
        ?`Open for your dates`
        :`Reserved ${fmtDate(u.start)}–${fmtDate(u.end)} · Other dates open`;
      tone=start&&end&&start<=end?'open':'reserved';
    }
    const thumb=document.createElement('span');thumb.className='acc-tile-thumb';
    const img=document.createElement('img');img.src=thumbById(accId);img.alt='';img.decoding='async';
    thumb.append(img);
    const copy=document.createElement('span');copy.className='acc-tile-copy';
    const nameEl=document.createElement('span');nameEl.className='acc-tile-name';nameEl.textContent=accName;
    const stEl=document.createElement('span');stEl.className='acc-tile-status';stEl.dataset.tone=tone;stEl.textContent=statusText;
    copy.append(nameEl,stEl);
    const cb=document.createElement('input');cb.type='checkbox';cb.value=accId;cb.checked=checked;cb.disabled=Boolean(conflict);
    cb.onchange=()=>{
      if(cb.checked)selectedAccessories.add(accId);
      else selectedAccessories.delete(accId);
      label.classList.toggle('is-checked',cb.checked);
      updateAccessoryCount();
      updateBookingSummary(selected);
    };
    label.append(thumb,copy,cb);
    grid.append(label);
  }
  updateAccessoryCount();
  updateBookingSummary(selected);
}
function updateAccessoryCount(){
  const countEl=$('#acc-picker-count');
  if(!countEl)return;
  const n=selectedAccessories.size;
  countEl.hidden=n===0;
  countEl.textContent=n===1?'1 selected':`${n} selected`;
}
function updateReturnDueNote(){
  const f=$('#booking'),note=$('#return-due-note'),ev=f.event.value;
  if(!ev){note.hidden=true;note.textContent='';return}
  const due=addDays(ev,3);
  note.textContent=f.end.value&&f.end.value>due
    ?`Return is due within 3 calendar days after the event (${due}). Selected return date is after that window.`
    :`Return due within 3 calendar days after event: ${due}.`;
  note.hidden=false;
}
function configureDepositQr(){
  const card=$('#qr-card'),img=$('#gcash-qr-img'),caption=$('#qr-caption'),pending=$('#qr-pending'),saveBtn=$('#save-qr-btn');
  if(!DEPOSIT_QR_SRC){
    card.hidden=true;pending.hidden=false;return;
  }
  if(CONFIRMED_RECIPIENT_NAME){
    caption.replaceChildren(document.createTextNode('GCash / InstaPay QR · '),Object.assign(document.createElement('strong'),{textContent:'Recipient: '+CONFIRMED_RECIPIENT_NAME}));
  }else{
    caption.textContent='GCash / InstaPay QR · Verify recipient details in your app before sending. Display name will be listed once confirmed by Kian.';
  }
  img.onload=()=>{card.hidden=false;pending.hidden=true};
  img.onerror=()=>{card.hidden=true;pending.hidden=false};
  if(img.getAttribute('src')!==DEPOSIT_QR_SRC)img.src=DEPOSIT_QR_SRC;
  if(img.complete){card.hidden=!img.naturalWidth;pending.hidden=!!img.naturalWidth}
  if(saveBtn&&!saveBtn.dataset.bound){
    saveBtn.dataset.bound='1';
    saveBtn.onclick=async ()=>{
      const label=saveBtn.querySelector('span');
      const prev=label?label.textContent:'Save QR';
      try{
        const res=await fetch(DEPOSIT_QR_SRC);
        if(!res.ok)throw new Error('qr fetch failed');
        const blob=await res.blob();
        const url=URL.createObjectURL(blob);
        const a=document.createElement('a');
        a.href=url;a.download='kcreation-gcash-deposit-qr.png';
        document.body.append(a);a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),1500);
      }catch{
        const a=document.createElement('a');
        a.href=DEPOSIT_QR_SRC;a.download='kcreation-gcash-deposit-qr.png';
        document.body.append(a);a.click();a.remove();
      }
      if(label){
        label.textContent='QR Saved';
        setTimeout(()=>{label.textContent=prev},2000);
      }
    };
  }
}
function setupSlideConfirm(form,onConfirm){
  const root=form.querySelector('[data-slide-confirm]');
  const track=root.querySelector('.slide-track');
  const thumb=root.querySelector('.slide-thumb');
  const promptText=root.querySelector('.slide-prompt-text');
  const labels={
    idle:root.dataset.idle||'Slide to confirm',
    ready:root.dataset.ready||'Release to confirm',
    sending:root.dataset.sending||'Submitting…',
    sent:root.dataset.sent||'Confirmed',
  };
  let drag=null,currentX=0,progress=0,locked=false;
  const maxTravel=()=>Math.max(1,track.clientWidth-thumb.offsetWidth-10);
  function setPos(px){
    const max=maxTravel();
    currentX=Math.max(0,Math.min(max,px));
    progress=currentX/max;
    root.style.setProperty('--slide-x',currentX.toFixed(1)+'px');
    root.style.setProperty('--slide-pct',progress.toFixed(4));
    thumb.setAttribute('aria-valuenow',String(Math.round(progress*100)));
  }
  function setState(state,customLabel){
    root.dataset.state=state;
    promptText.textContent=customLabel||labels[state]||labels.idle;
    thumb.disabled=state==='sending'||state==='sent';
    locked=state==='sending'||state==='sent';
  }
  function shake(){
    root.classList.remove('is-invalid');
    void root.offsetWidth;
    root.classList.add('is-invalid');
  }
  function reset(){
    root.classList.remove('dragging','is-invalid');
    locked=false;
    setState('idle');
    setPos(0);
  }
  async function attemptConfirm(){
    if(locked)return;
    if(!form.reportValidity()){
      reset();
      shake();
      return;
    }
    setPos(maxTravel());
    setState('sending');
    const ok=await onConfirm();
    if(ok&&typeof ok==='object'){
      setPos(maxTravel());
      setState('sent',ok.label||labels.sent);
    }else if(ok){
      setPos(maxTravel());
      setState('sent');
    }else{
      reset();
    }
  }
  thumb.addEventListener('pointerdown',e=>{
    if(locked||e.button!==0)return;
    e.preventDefault();
    drag={id:e.pointerId,startX:e.clientX,baseX:currentX};
    root.classList.add('dragging');
    root.classList.remove('is-invalid');
    try{thumb.setPointerCapture(e.pointerId)}catch{}
  });
  thumb.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId||locked)return;
    setPos(drag.baseX+(e.clientX-drag.startX));
    setState(progress>=.82?'ready':'idle');
  });
  function release(e){
    if(!drag||drag.id!==e.pointerId)return;
    drag=null;
    root.classList.remove('dragging');
    if(progress>=.82){
      attemptConfirm();
    }else{
      setState('idle');
      setPos(0);
    }
  }
  thumb.addEventListener('pointerup',release);
  thumb.addEventListener('pointercancel',release);
  thumb.addEventListener('keydown',e=>{
    if(locked)return;
    if(e.key==='ArrowRight'){
      e.preventDefault();
      const next=Math.min(1,progress+.25);
      setPos(next*maxTravel());
      if(next>=.95)attemptConfirm();
      else setState(next>=.82?'ready':'idle');
    }else if(e.key==='ArrowLeft'){
      e.preventDefault();
      const next=Math.max(0,progress-.25);
      setPos(next*maxTravel());
      setState(next>=.82?'ready':'idle');
    }else if(e.key==='Home'){
      e.preventDefault();reset();
    }else if(e.key==='End'||e.key==='Enter'||e.key===' '){
      e.preventDefault();attemptConfirm();
    }
  });
  form.addEventListener('submit',e=>{
    e.preventDefault();
    if(!locked){
      shake();
      thumb.focus();
    }
  });
  new ResizeObserver(()=>{if(locked)setPos(maxTravel());else setPos(progress*maxTravel())}).observe(track);
  return {reset};
}

let makeupOccasion='';
function fmtClockTime(hhmm){
  if(!hhmm||!hhmm.includes(':'))return '';
  const [h,m]=hhmm.split(':').map(Number);
  const ap=h>=12?'PM':'AM';
  const h12=((h+11)%12)+1;
  return `${h12}:${String(m).padStart(2,'0')} ${ap}`;
}
function buildMakeupMetaLine(){
  const parts=[];
  if(makeupOccasion)parts.push(`Occasion: ${makeupOccasion}`);
  const readyBy=$('#makeup-ready-by')?.value;
  if(readyBy)parts.push(`Ready by: ${fmtClockTime(readyBy)}`);
  const lookRef=$('#makeup-look-ref')?.value;
  if(lookRef)parts.push(`Reference: ${lookRef}`);
  if($('#makeup-outfit-tie')?.checked)parts.push('Also renting a KCreation outfit');
  return parts;
}
function updateMakeupSummary(){
  const input=$('#makeup-guests'),caption=$('#guest-caption'),hint=$('#ready-by-hint'),line=$('#makeup-summary-line');
  const n=Math.max(1,Math.min(99,parseInt(input?.value,10)||1));
  const sessionLabel=n===1?'Solo hair & makeup package':n===2?'Duo hair & makeup package · 2 people':`Group hair & makeup package · ${n} people`;
  if(caption)caption.textContent=sessionLabel;
  if(hint){
    hint.textContent=n>=2
      ?'Recommended for groups so Kian can plan call time'
      :'When you need to be ready for the event';
  }
  if(line){
    const meta=buildMakeupMetaLine();
    line.textContent=[sessionLabel,...meta].join(' · ');
  }
}
function updateGuestCaption(){updateMakeupSummary()}
document.querySelectorAll('#makeup-occasion-chips .choice-chip').forEach(btn=>{
  btn.onclick=()=>{
    const next=makeupOccasion===btn.dataset.occasion?'':btn.dataset.occasion;
    makeupOccasion=next;
    document.querySelectorAll('#makeup-occasion-chips .choice-chip').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.occasion===makeupOccasion)));
    updateMakeupSummary();
  };
});
$('#makeup-ready-by')?.addEventListener('input',updateMakeupSummary);
$('#makeup-look-ref')?.addEventListener('change',updateMakeupSummary);
$('#makeup-outfit-tie')?.addEventListener('change',updateMakeupSummary);
document.querySelectorAll('.guest-stepper .stepper-btn').forEach(btn=>{
  btn.onclick=()=>{
    const input=$('#makeup-guests');
    const next=Math.max(1,Math.min(99,(parseInt(input.value,10)||1)+Number(btn.dataset.step)));
    input.value=String(next);
    updateMakeupSummary();
  };
});
$('#makeup-guests')?.addEventListener('input',updateMakeupSummary);

let rentalSlider,makeupSlider;
const turnstileSitekey=document.querySelector('meta[name="turnstile-sitekey"]')?.content.trim();
const turnstileWidgets=new WeakMap();
let turnstileScript;

function loadTurnstile(){
  if(!turnstileScript){
    turnstileScript=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async=true;
      const fail=()=>{
        clearTimeout(timeout);
        script.remove();
        turnstileScript=undefined;
        reject(new Error('Security verification could not load. Please try again.'));
      };
      const timeout=setTimeout(fail,10_000);
      script.onerror=fail;
      script.onload=()=>{
        if(!window.turnstile?.render){fail();return}
        clearTimeout(timeout);
        resolve(window.turnstile);
      };
      document.head.append(script);
    });
  }
  return turnstileScript;
}

async function bookingWidget(form){
  const api=await loadTurnstile();
  if(!form.closest('dialog').open)return;
  if(!turnstileWidgets.has(form)){
    const host=form.querySelector('[data-turnstile-action]');
    const id=api.render(host,{
      sitekey:turnstileSitekey,
      action:host.dataset.turnstileAction,
      appearance:'interaction-only',
      size:host.clientWidth<300?'compact':'normal',
      'response-field':false,
    });
    turnstileWidgets.set(form,{api,id});
  }
  return turnstileWidgets.get(form);
}

function prepareBookingWidget(form){
  if(!turnstileSitekey)return;
  const widget=turnstileWidgets.get(form);
  if(widget)widget.api.reset(widget.id);
  else bookingWidget(form).catch(()=>{});
}

function openBooking(item){
  selected=item;
  selectedAccessories.clear();
  const f=$('#booking');f.reset();$('#rentBadge').textContent='Rental request';$('#rentName').textContent=item[1];
  const thumb=$('#rentThumb');if(thumb){thumb.src=thumbById(item[0]);thumb.alt=item[1]}
  const submeta=$('#rentSubmeta');if(submeta){const sz=item[3]==='One size'?item[3]:'Size '+item[3];submeta.textContent=item[2]+' · '+sz}
  const pill=$('#summary-status');pill.textContent='Before approval: Rental Request Received';pill.dataset.state='draft';
  f.size.replaceChildren(new Option(item[3],item[3]));
  for(const k of ['start','end','event'])f.elements[k].min=today();
  f.event.max='';
  showReservedDates();
  renderAccessoryPicker();
  updateBookingSummary(item);
  updateReturnDueNote();
  configureDepositQr();
  $('#bookStatus').textContent='';
  $('#rent-ref-box').hidden=true;
  rentalSlider?.reset();
  const rentDlg=$('#rent');
  rentDlg.showModal();
  prepareBookingWidget(f);
  rentDlg.scrollTop=0;
  requestAnimationFrame(()=>rentalSlider?.reset());
}
$('#booking').oninput=e=>{if(e.target?.closest('#acc-picker-grid'))return;const f=$('#booking');f.end.min=f.start.value||today();f.event.min=f.start.value||today();f.event.max=f.end.value;showReservedDates();renderAccessoryPicker();updateReturnDueNote();$('#bookStatus').textContent=''};
function openMakeupBooking(){
  const f=$('#makeup-form');f.reset();f.elements.slot.min=today()+'T00:00';
  makeupOccasion='';
  document.querySelectorAll('#makeup-occasion-chips .choice-chip').forEach(b=>b.setAttribute('aria-pressed','false'));
  const badge=$('#makeupBadge');if(badge)badge.textContent='Makeup request';
  const sumPill=$('#makeup-summary-status');if(sumPill){sumPill.textContent='Pending Kian’s confirmation';sumPill.dataset.state='draft'}
  updateMakeupSummary();
  $('#makeup-status').textContent='';
  $('#makeup-ref-box').hidden=true;
  makeupSlider?.reset();
  const makeupDlg=$('#makeup-dialog');
  makeupDlg.showModal();
  prepareBookingWidget(f);
  makeupDlg.scrollTop=0;
  requestAnimationFrame(()=>makeupSlider?.reset());
}
$('#makeup-book').onclick=openMakeupBooking;
$('[data-makeup-book]').onclick=openMakeupBooking;
document.querySelector('#plan-your-look a[href="#wardrobe"]')?.addEventListener('click',e=>{
  e.preventDefault();
  $('#wardrobe').scrollIntoView({behavior:'smooth'});
});
if(matchMedia('(hover:hover) and (pointer:fine)').matches&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  for(const btn of document.querySelectorAll('.atelier-btn')){
    btn.addEventListener('pointermove',e=>{
      if(btn.disabled)return;
      const r=btn.getBoundingClientRect();
      const x=e.clientX-r.left,y=e.clientY-r.top;
      btn.style.setProperty('--px',(x/r.width*100).toFixed(1)+'%');
      btn.style.setProperty('--py',(y/r.height*100).toFixed(1)+'%');
      btn.style.setProperty('--mx',((x/r.width-.5)*6).toFixed(2)+'px');
      btn.style.setProperty('--my',((y/r.height-.5)*4).toFixed(2)+'px');
    });
    btn.addEventListener('pointerleave',()=>{
      btn.style.setProperty('--mx','0px');
      btn.style.setProperty('--my','0px');
    });
  }
}

const portraitDialog=$('#portrait-dialog');
const previewPortrait=portraitDialog.querySelector('img');
$('.lookbook-grid').addEventListener('click',event=>{
  const link=event.target.closest('a');
  if(!link||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  previewPortrait.alt=link.querySelector('img').alt;
  previewPortrait.src=link.href;
  portraitDialog.showModal();
});

async function postForm(form,endpoint,status,extra,onSuccess){
  let widget,token;
  if(turnstileSitekey){
    try{
      widget=await bookingWidget(form);
      if(!widget)return false;
      token=widget.api.getResponse(widget.id);
    }catch{
      $(status).textContent='Security verification could not load. Please try again.';
      return false;
    }
    if(!token){
      $(status).textContent='Wait for the security check to finish, then submit again.';
      return false;
    }
  }
  try{
    const payload={...Object.fromEntries(new FormData(form)),...extra()};
    if(token)payload['cf-turnstile-response']=token;
    const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const data=await res.json();
    $(status).textContent=data.message;
    if(!res.ok)return false;
    if(onSuccess)onSuccess(data);
    return {label:data.status_label};
  }catch{
    $(status).textContent='Could not save the request. Please try again.';
    return false;
  }finally{
    if(widget)widget.api.reset(widget.id);
  }
}
function showRefReceipt(prefix,ref,contactVal){
  const box=$(`#${prefix}-ref-box`),codeEl=$(`#${prefix}-ref-code`),copyBtn=$(`#${prefix}-copy-ref`),checkBtn=$(`#${prefix}-check-ref`);
  if(!box||!codeEl||!ref)return;
  codeEl.textContent=ref;
  box.hidden=false;
  copyBtn.onclick=async()=>{
    try{await navigator.clipboard.writeText(ref);copyBtn.textContent='Copied!';setTimeout(()=>{copyBtn.textContent='Copy code'},1800)}catch{}
  };
  checkBtn.onclick=()=>{
    box.closest('dialog')?.close();
    openStatusDialog(ref,contactVal||'');
  };
}
rentalSlider=setupSlideConfirm($('#booking'),()=>{
  const f=$('#booking');
  const mainConflict=selected?itemAvailInfo(selected[0]).conflictFor(f.start.value,f.end.value):null;
  if(mainConflict){
    $('#bookStatus').textContent=`${selected[1]} is already reserved from ${fmtDate(mainConflict.start)} to ${fmtDate(mainConflict.end)} (next available ${fmtDate(mainConflict.nextFree)}). Choose other available dates.`;
    return false;
  }
  return postForm(f,'request','#bookStatus',()=>({item:selected[0],accessories:[...selectedAccessories]}),data=>{
    const label=data.status_label||'Rental Request Received';
    $('#rentBadge').textContent=label;
    const pill=$('#summary-status');pill.textContent=label;pill.dataset.state='received';
    if(data.ref)showRefReceipt('rent',data.ref,f.elements.contact.value);
    refreshAvailability();
  });
});
makeupSlider=setupSlideConfirm($('#makeup-form'),()=>postForm($('#makeup-form'),'appointment','#makeup-status',()=>{
  const rawNote=($('#makeup-form').elements.message.value||'').trim();
  const meta=buildMakeupMetaLine();
  const composed=meta.length?(rawNote?meta.join(' · ')+'\n'+rawNote:meta.join(' · ')):rawNote;
  return {message:composed.slice(0,1000)};
},data=>{
  const badge=$('#makeupBadge');if(badge)badge.textContent='Appointment Request Sent';
  const sumPill=$('#makeup-summary-status');if(sumPill){sumPill.textContent='Appointment Request Sent';sumPill.dataset.state='received'}
  if(data.ref)showRefReceipt('makeup',data.ref,$('#makeup-form').elements.contact.value);
}));

function fmtStatusDateTime(slot){
  if(!slot||!slot.includes('T'))return fmtDate(slot);
  const [d,t]=slot.split('T');
  return `${fmtDate(d)}, ${fmtClockTime(t)}`;
}
function renderStatusResult(info){
  const box=$('#status-result');
  box.replaceChildren();
  const top=document.createElement('div');top.className='status-result-top';
  const title=document.createElement('h3');
  title.textContent=info.kind==='rental'?`${info.ref} · ${info.piece}`:`${info.ref} · Makeup (${info.guests} ${info.guests===1?'person':'people'})`;
  const badge=document.createElement('span');badge.className='status-badge-live';badge.dataset.code=info.status_code;badge.textContent=info.status_label;
  top.append(title,badge);
  const dl=document.createElement('dl');dl.className='status-result-dl';
  const addRow=(k,v)=>{const div=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=v;div.append(dt,dd);dl.append(div)};
  if(info.kind==='rental'){
    addRow('Size',info.size==='One size'?info.size:'Size '+info.size);
    addRow('Rental dates',`${fmtDate(info.start)} to ${fmtDate(info.end)}${info.event?' (Event '+fmtDate(info.event)+')':''}`);
    if(info.accessories?.length)addRow('Included accessories',info.accessories.join(', '));
    if(info.rental_price)addRow('Rental price',`${peso(info.rental_price)} (bal. ${peso(Math.max(0,info.rental_price-DOWN_PAYMENT))})`);
    addRow('Down payment (₱500)',info.down_payment_status==='received'?'Verified received':'Pending verification');
    addRow('Security deposit (₱1,000)',info.deposit_status==='received'?'Verified held':info.deposit_status==='returned'?'Returned':'Pending verification');
  }else{
    addRow('Party size',`${info.guests} ${info.guests===1?'person':'people'}`);
    addRow('Requested time',`${fmtStatusDateTime(info.slot)}${info.status_code==='confirmed'&&info.until?' to '+fmtClockTime(info.until.split('T')[1]):''}`);
  }
  const note=document.createElement('p');note.className='status-next-note';
  const msgMap={
    pending:'Kian has received your request and will message you once availability is reviewed.',
    confirmed:info.kind==='rental'?'Your booking is confirmed. Please return all items within 3 calendar days after your event.':'Your makeup appointment is confirmed. Reach out to Kian anytime for look or timing updates.',
    returned:'All rented items have been marked returned. Thank you for choosing KCreation!',
    declined:'This request could not be accommodated for those dates or times. Feel free to request another open date or message Kian.',
    cancelled:'This booking has been cancelled. Message Kian if you would like to reschedule.',
  };
  note.textContent=msgMap[info.status_code]||'';
  box.append(top,dl,note);
  box.hidden=false;
}
function openStatusDialog(prefillRef='',prefillVerify=''){
  const dlg=$('#status-dialog'),refIn=$('#status-ref-input'),verIn=$('#status-verify-input');
  $('#status-error').textContent='';
  $('#status-result').hidden=true;
  if(prefillRef)refIn.value=prefillRef;
  if(prefillVerify)verIn.value=prefillVerify;
  dlg.showModal();
  dlg.scrollTop=0;
  if(prefillRef&&prefillVerify){$('#status-form').requestSubmit()}
  else if(prefillRef){verIn.focus()}
  else{refIn.focus()}
}
document.querySelectorAll('[data-open-status]').forEach(el=>el.addEventListener('click',e=>{e.preventDefault();openStatusDialog()}));
$('#status-form')?.addEventListener('submit',async e=>{
  e.preventDefault();
  const btn=$('#status-submit-btn'),errEl=$('#status-error'),resEl=$('#status-result');
  const ref=$('#status-ref-input').value.trim(),verify=$('#status-verify-input').value.trim();
  errEl.textContent='';resEl.hidden=true;btn.disabled=true;btn.textContent='Checking…';
  try{
    const res=await fetch(`status?ref=${encodeURIComponent(ref)}&verify=${encodeURIComponent(verify)}`,{cache:'no-store'});
    const data=await res.json();
    if(!res.ok){errEl.textContent=data.message||'No matching booking found.';return}
    renderStatusResult(data);
  }catch{
    errEl.textContent='Could not check status right now. Please try again.';
  }finally{
    btn.disabled=false;btn.textContent='Check live status';
  }
});
const checkParam=new URLSearchParams(location.search).get('check');
if(checkParam){requestAnimationFrame(()=>openStatusDialog(checkParam))}
document.querySelectorAll('dialog .close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
const photoZoomDlg=$('#photo-zoom-dialog'),photoZoomImg=$('#photo-zoom-img');
function openPhotoZoom(src,title,label){
  if(!photoZoomDlg||!photoZoomImg)return;
  $('#photo-zoom-title').textContent=title;
  $('#photo-zoom-caption').textContent=label;
  photoZoomImg.src=src;
  photoZoomImg.alt=title+' - '+label;
  photoZoomDlg.showModal();
}
if(photoZoomDlg){
  photoZoomDlg.addEventListener('click',e=>{if(e.target===photoZoomDlg)photoZoomDlg.close()});
}
const FILM_ORDER=[1,5,2,6,3,7,4,8,9,10];
const comparison=$('#comparison'),wipe=$('#wipe');
function split(value){
  comparison.style.setProperty('--split',value+'%');
  wipe.setAttribute('aria-valuetext',value+' percent before makeup');
}
wipe.oninput=()=>split(wipe.value);
function mode(compare){
  comparison.hidden=!compare;$('#player').hidden=compare;
  $('#back-to-look').hidden=compare;
  if(compare)$('#player').pause();
}
function playLook(){mode(false);$('#player').focus();$('#player').play().catch(()=>{})}
$('#play-look').onclick=playLook;
$('#back-to-look').onclick=()=>{mode(true);wipe.focus()};
$('#player').onended=()=>mode(true);
let pointerStart;
wipe.onpointerdown=e=>{pointerStart=[e.clientX,e.clientY]};
wipe.onpointercancel=()=>{pointerStart=null};
wipe.onpointerup=e=>{
  if(pointerStart&&Math.hypot(e.clientX-pointerStart[0],e.clientY-pointerStart[1])<5)playLook();
  pointerStart=null;
};
wipe.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();playLook()}};
function film(slot){
  const idx=Math.max(0,Math.min(FILM_ORDER.length-1,(Number(slot)||1)-1));
  const fileNum=FILM_ORDER[idx];
  const num=String(idx+1).padStart(2,'0'),v=$('#player');
  mode(true);v.pause();v.poster='assets/film'+fileNum+'.jpg';v.src='assets/film'+fileNum+'.mp4';
  $('#filmTitle').textContent='Makeup reel '+num;
  $('#before-frame').src='assets/film'+fileNum+'-before.jpg';$('#after-frame').src='assets/film'+fileNum+'-after.jpg';
  wipe.value=50;split(50);
  buttons($('#playlist'),FILM_ORDER.map((_,i)=>String(i+1).padStart(2,'0')),num,x=>film(Number(x)));
  [...$('#playlist').children].forEach((b,pos)=>{
    const fNum=FILM_ORDER[pos];
    const thumbnail=new Image();thumbnail.decoding='async';thumbnail.alt='';thumbnail.src='assets/film'+fNum+'.jpg';
    b.setAttribute('aria-label','Makeup reel '+b.textContent);b.prepend(thumbnail);
  });
}
let filmReady=false;
const galleryEl=$('#makeup-gallery');
function onFilmScroll(){
  if(filmReady||!galleryEl)return;
  if(galleryEl.getBoundingClientRect().top<window.innerHeight+500)initFilm();
}
function initFilm(){
  if(filmReady)return;
  filmReady=true;
  window.removeEventListener('scroll',onFilmScroll);
  film(1);
}
if(galleryEl&&'IntersectionObserver' in window){
  const filmObserver=new IntersectionObserver(entries=>{
    if(entries.some(entry=>entry.isIntersecting)){
      initFilm();
      filmObserver.disconnect();
    }
  },{rootMargin:'400px 0px'});
  filmObserver.observe(galleryEl);
  window.addEventListener('scroll',onFilmScroll,{passive:true});
}else{
  initFilm();
}
document.querySelectorAll('a[href="#films"], a[href="#makeup-gallery"]').forEach(link=>link.addEventListener('click',initFilm));
function updateAvailability(card){
  const badge=card.querySelector('.avail');
  const st=currentStatus(card.dataset.item);
  if(badge.textContent!==st.text)badge.textContent=st.text;
  badge.dataset.state=st.state;
  badge.hidden=!st.text;
}
function showReservedDates(){
  if(!selected)return;
  const box=$('#blocked'),conflictEl=$('#date-conflict-note');
  const info=itemAvailInfo(selected[0]);
  const isAccessory=selected[2]==='Accessories';
  box.replaceChildren();
  if(info.activeOut){
    const lead=document.createElement('div');
    const strong=document.createElement('strong');
    strong.textContent=`Rented for now · Next available ${fmtDate(info.nextFree)}.`;
    const bundledName=info.activeOut.bundled_with?catalogById.get(info.activeOut.bundled_with)?.[1]:null;
    const rest=bundledName
      ?` Currently paired with ${bundledName}. You can still request this ${isAccessory?'accessory':'piece'} for other available dates.`
      :` You can still request this ${isAccessory?'accessory':'piece'} for other available dates.`;
    lead.append(strong,document.createTextNode(rest));
    box.append(lead);
  }
  if(info.upcoming.length){
    const line=document.createElement('div');
    line.className='req-blocked-dates';
    const ranges=info.upcoming.map(b=>`${fmtDate(b.start)} to ${fmtDate(b.end)}`).join(', ');
    line.textContent=info.activeOut
      ?`Reserved dates: ${ranges}`
      :`Reserved dates: ${ranges}. Other dates are open to request.`;
    box.append(line);
  }
  box.dataset.tone=info.activeOut?'out':'reserved';
  box.hidden=!info.activeOut&&!info.upcoming.length;
  if(conflictEl){
    const f=$('#booking');
    const hit=info.conflictFor(f.start.value,f.end.value);
    if(hit){
      conflictEl.textContent=`${selected[1]} is reserved from ${fmtDate(hit.start)} to ${fmtDate(hit.end)} (next available ${fmtDate(hit.nextFree)}). Pick other open dates to continue.`;
      conflictEl.hidden=false;
    }else{
      conflictEl.hidden=true;
      conflictEl.textContent='';
    }
  }
}
let refreshing=false;
async function refreshAvailability(force=false){
  if((!force&&document.hidden)||refreshing)return;
  refreshing=true;
  try{
    const response=await fetch('availability',{cache:'no-store'});
    if(!response.ok)return;
    reserved=await response.json();
    document.querySelectorAll('.card[data-item]').forEach(updateAvailability);
    if($('#rent').open){showReservedDates();renderAccessoryPicker();}
  } catch {
    // Keep the last availability until the server responds again.
  } finally {refreshing=false}
}
window.addEventListener('focus',()=>refreshAvailability());
setInterval(()=>refreshAvailability(),4000);
if(matchMedia('(hover:hover) and (pointer:fine)').matches&&!matchMedia('(prefers-reduced-motion:reduce)').matches){
  document.querySelectorAll('.editorial-frame, #plan-your-look figure').forEach(el=>{
    const isSpread=el.classList.contains('editorial-frame');
    el.addEventListener('pointermove',e=>{
      if(e.pointerType!=='mouse')return;
      const r=el.getBoundingClientRect();
      const nx=((e.clientX-r.left)/r.width-0.5)*2;
      const ny=((e.clientY-r.top)/r.height-0.5)*2;
      el.classList.add('is-hovering');
      el.style.setProperty('--rx',(-ny*(isSpread?4:3)).toFixed(2)+'deg');
      el.style.setProperty('--ry',(nx*(isSpread?4.5:3.5)).toFixed(2)+'deg');
      el.style.setProperty('--gx',(50+nx*42).toFixed(1)+'%');
      el.style.setProperty('--gy',(50+ny*42).toFixed(1)+'%');
    });
    el.addEventListener('pointerleave',()=>{
      el.classList.remove('is-hovering');
      el.style.removeProperty('--rx');
      el.style.removeProperty('--ry');
      el.style.removeProperty('--gx');
      el.style.removeProperty('--gy');
    });
  });
}
display(current);render();refreshAvailability(true);
