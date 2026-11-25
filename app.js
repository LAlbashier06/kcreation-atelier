import {showModel,attachHover,restoreStage} from './model.js?v=showcase-4';
const $=s=>document.querySelector(s);
const items=await fetch('catalog.json').then(r=>r.json());
let reserved=await fetch('availability').then(r=>r.json()),category='Barong',style='All styles',selected;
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
    tab.querySelector('img').src='assets/'+meta.thumb+'-form.webp';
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
function itemPrice(item){const raw=item?.[6];return typeof raw==='number'&&Number.isFinite(raw)&&raw>0?raw:null}
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function addDays(day,days){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
function nextDay(day){return addDays(day,1)}
function currentStatus(id){
  const now=today(),dates=reserved.filter(b=>b.item===id&&b.handed_over!==0).sort((a,b)=>a.start.localeCompare(b.start));let free=now;
  for(const b of dates)if(b.start<=free&&b.end>=free)free=nextDay(b.end);
  return free===now?'Request dates':'Rented now · Next available '+free;
}
function buttons(el,options,active,cb){el.replaceChildren();for(const text of options){const b=document.createElement('button');b.textContent=text;b.setAttribute('aria-pressed',String(text===active));b.onclick=()=>cb(text);el.append(b)}}
let current=items.find(item=>item[0]==='classic1');
function collectionItems(){
  return items.filter(item=>category==='Barong'?item[2].endsWith('Barong')&&(style==='All styles'||item[2]===style):item[2]===category);
}
function display(item){
  current=item;restoreStage();showModel(item);
}
function choose(value){
  const barongStyle=value==='Modern Barong'||value==='Classic Barong';
  category=barongStyle?'Barong':value;style=barongStyle?value:'All styles';
  display(collectionItems()[0]);render(true);
}
for(const [id,step] of [['prev-look',-1],['next-look',1]]){
  document.getElementById(id).onclick=()=>{
    const pieces=collectionItems();display(pieces[(pieces.indexOf(current)+step+pieces.length)%pieces.length]);
  };
}
$('#collection-choice').onchange=e=>choose(e.target.value);
buttons($('#filters'),categories,category,choose);
function createCard(item){
  const [id,name,type,size,desc]=item,card=document.createElement('article');card.className='card';
  const accessory=type==='Accessories';
  card.innerHTML='<div class="surface"><span class="card-light" aria-hidden="true"></span><span class="card-shadow" aria-hidden="true"></span><img loading="lazy"></div><small></small><h3></h3><details class="fabric-notes"><summary></summary><p class="desc"></p></details><p class="meta"></p><p class="avail"></p><div class="links"><button>View in 3D</button><button>Photos</button><button>RENT</button></div>';
  const price=itemPrice(item);
  const sizeLabel=size==='One size'?size:'Size '+size;
  const q=s=>card.querySelector(s);q('img').src='assets/'+id+'-form.webp';q('img').alt=name;q('small').textContent=type;q('h3').textContent=name;q('summary').textContent=accessory?'Piece details':'Garment details';q('.desc').textContent=desc;q('.meta').textContent=sizeLabel+' · '+(price?peso(price):'Price on request');card.dataset.item=id;updateAvailability(card);
  attachHover(q('.surface'),item);
  const [model,photos,rent]=card.querySelectorAll('button');
  model.onclick=()=>{
    if(accessory&&category!=='Accessories'){category='Accessories';style='All styles';render()}
    display(item);$('#stage').scrollIntoView({block:'center'});$('#stage').focus({preventScroll:true});
  };
  photos.onclick=()=>{ $('#photoName').textContent=name;$('#photos').replaceChildren();
    for(const [i,key] of [id,item[5]].filter(Boolean).entries()){const fig=document.createElement('figure'),im=new Image(),caption=document.createElement('figcaption');im.src='assets/'+key+'.webp';im.alt=name+' - '+(i?'back':'front');caption.textContent=i?'Back view':'Front view';fig.append(im,caption);$('#photos').append(fig)}$('#detail').showModal()};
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
  const card=$('#qr-card'),img=$('#gcash-qr-img'),caption=$('#qr-caption'),pending=$('#qr-pending');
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
    thumb.setPointerCapture(e.pointerId);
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

function updateGuestCaption(){
  const input=$('#makeup-guests'),caption=$('#guest-caption');
  if(!input||!caption)return;
  const n=Math.max(1,Math.min(99,parseInt(input.value,10)||1));
  caption.textContent=n===1?'Solo makeup session':n===2?'Duo session · 2 people':`Group session · ${n} people`;
}
document.querySelectorAll('.guest-stepper .stepper-btn').forEach(btn=>{
  btn.onclick=()=>{
    const input=$('#makeup-guests');
    const next=Math.max(1,Math.min(99,(parseInt(input.value,10)||1)+Number(btn.dataset.step)));
    input.value=String(next);
    updateGuestCaption();
  };
});
$('#makeup-guests')?.addEventListener('input',updateGuestCaption);

let rentalSlider,makeupSlider;
function openBooking(item){
  selected=item;
  showReservedDates();
  const f=$('#booking');f.reset();$('#rentBadge').textContent='Rental request';$('#rentName').textContent=item[1];
  const thumb=$('#rentThumb');if(thumb){thumb.src='assets/'+item[0]+'-form.webp';thumb.alt=item[1]}
  const submeta=$('#rentSubmeta');if(submeta){const sz=item[3]==='One size'?item[3]:'Size '+item[3];submeta.textContent=item[2]+' · '+sz}
  const pill=$('#summary-status');pill.textContent='Before approval: Rental Request Received';pill.dataset.state='draft';
  f.size.replaceChildren(new Option(item[3],item[3]));
  for(const k of ['start','end','event'])f.elements[k].min=today();
  f.event.max='';
  updateBookingSummary(item);
  updateReturnDueNote();
  configureDepositQr();
  $('#bookStatus').textContent='';
  rentalSlider?.reset();
  $('#rent').showModal();
  requestAnimationFrame(()=>rentalSlider?.reset());
}
$('#booking').oninput=()=>{const f=$('#booking');f.end.min=f.start.value||today();f.event.min=f.start.value||today();f.event.max=f.end.value;updateReturnDueNote();$('#bookStatus').textContent=''};
function openMakeupBooking(){
  const f=$('#makeup-form');f.reset();f.elements.slot.min=today()+'T00:00';
  updateGuestCaption();
  $('#makeup-status').textContent='';
  makeupSlider?.reset();
  $('#makeup-dialog').showModal();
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
  try{
    const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...Object.fromEntries(new FormData(form)),...extra()})});
    const data=await res.json();
    $(status).textContent=data.message;
    if(!res.ok)return false;
    if(onSuccess)onSuccess(data);
    return {label:data.status_label};
  }catch{
    $(status).textContent='Could not save the request. Please try again.';
    return false;
  }
}
rentalSlider=setupSlideConfirm($('#booking'),()=>postForm($('#booking'),'request','#bookStatus',()=>({item:selected[0]}),data=>{
  const label=data.status_label||'Rental Request Received';
  $('#rentBadge').textContent=label;
  const pill=$('#summary-status');pill.textContent=label;pill.dataset.state='received';
}));
makeupSlider=setupSlideConfirm($('#makeup-form'),()=>postForm($('#makeup-form'),'appointment','#makeup-status',()=>({})));
document.querySelectorAll('dialog .close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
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
function film(n){mode(true);const num=String(n).padStart(2,'0'),v=$('#player');v.pause();v.poster='assets/film'+n+'.jpg';v.src='assets/film'+n+'.mp4';$('#filmTitle').textContent='Makeup film '+num;
  $('#before-frame').src='assets/film'+n+'-before.jpg';$('#after-frame').src='assets/film'+n+'-after.jpg';
  wipe.value=50;split(50);
  buttons($('#playlist'),Array.from({length:10},(_,i)=>String(i+1).padStart(2,'0')),num,x=>film(Number(x)));
  for(const b of $('#playlist').children){
    const thumbnail=new Image();thumbnail.loading='lazy';thumbnail.alt='';thumbnail.src='assets/film'+Number(b.textContent)+'.jpg';
    b.setAttribute('aria-label','Makeup film '+b.textContent);b.prepend(thumbnail);
  }
}
function updateAvailability(card){
  const badge=card.querySelector('.avail');
  const label=currentStatus(card.dataset.item);
  if(badge.textContent!==label)badge.textContent=label;
  badge.hidden=label==='Request dates';
}
function showReservedDates(){
  const blocks=reserved.filter(b=>b.item===selected[0]&&b.end>=today())
    .sort((a,b)=>a.start.localeCompare(b.start)).map(b=>b.start+' – '+b.end);
  const label=blocks.length?'Reserved dates: '+blocks.join(', '):'';
  if($('#blocked').textContent!==label)$('#blocked').textContent=label;
}
let refreshing=false;
async function refreshAvailability(){
  if(document.hidden||refreshing)return;
  refreshing=true;
  try{
    const response=await fetch('availability',{cache:'no-store'});
    if(!response.ok)return;
    reserved=await response.json();
    document.querySelectorAll('.card[data-item]').forEach(updateAvailability);
    if($('#rent').open)showReservedDates();
  } catch {
    // Keep the last availability until the server responds again.
  } finally {refreshing=false}
}
window.addEventListener('focus',refreshAvailability);
setInterval(refreshAvailability,4000);
display(current);render();film(1);
