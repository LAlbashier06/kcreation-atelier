import {showModel,attachHover,restoreStage} from './model.js?v=rounded-profile-2';
const $=s=>document.querySelector(s);
const items=await fetch('catalog.json').then(r=>r.json());
let reserved=await fetch('availability').then(r=>r.json()),category='Barong',style='All styles',selected;
const categories=['Barong','Formal Wear','Statement & Creative Wear'];
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function nextDay(day){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)}
function currentStatus(id){
  const now=today(),dates=reserved.filter(b=>b.item===id).sort((a,b)=>a.start.localeCompare(b.start));let free=now;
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
  display(collectionItems()[0]);render();
}
for(const [id,step] of [['prev-look',-1],['next-look',1]]){
  document.getElementById(id).onclick=()=>{
    const pieces=collectionItems();display(pieces[(pieces.indexOf(current)+step+pieces.length)%pieces.length]);
  };
}
$('#collection-choice').onchange=e=>choose(e.target.value);
buttons($('#filters'),categories,category,choose);
function render(){
  restoreStage();
  for(const b of $('#filters').children)b.setAttribute('aria-pressed',String(b.textContent===category));
  const headingName=category==='Statement & Creative Wear'?'Creative Wear':category;
  $('#collection-name').textContent=headingName+',';
  $('#collection-heading').classList.toggle('wide-title',category!=='Barong');
  $('#collection-choice').value=style==='All styles'?category:style;
  $('#cards').replaceChildren();
  for(const item of collectionItems()){
    const [id,name,type,size,desc]=item,card=document.createElement('article');card.className='card';
    card.innerHTML='<div class="surface"><img loading="lazy"></div><small></small><h3></h3><details class="fabric-notes"><summary>Garment details</summary><p class="desc"></p></details><p class="meta"></p><p class="avail"></p><div class="links"><button>View in 3D</button><button>Photos</button><button>RENT</button></div>';
    const q=s=>card.querySelector(s);q('img').src='assets/'+id+'-form.webp';q('img').alt=name;q('small').textContent=type;q('h3').textContent=name;q('.desc').textContent=desc;q('.meta').textContent='Size '+size+' · Price on request';card.dataset.item=id;updateAvailability(card);
    attachHover(q('.surface'),item);
    const [model,photos,rent]=card.querySelectorAll('button');model.onclick=()=>{display(item);$('#stage').scrollIntoView({block:'center'});$('#stage').focus({preventScroll:true})};
    photos.onclick=()=>{ $('#photoName').textContent=name;$('#photos').replaceChildren();
      for(const [i,key] of [id,item[5]].filter(Boolean).entries()){const fig=document.createElement('figure'),im=new Image(),caption=document.createElement('figcaption');im.src='assets/'+key+'.webp';im.alt=name+' — '+(i?'back':'front');caption.textContent=i?'Back view':'Front view';fig.append(im,caption);$('#photos').append(fig)}$('#detail').showModal()};
    rent.onclick=()=>openBooking(item);$('#cards').append(card);
  }
}
function openBooking(item){
  selected=item;
  showReservedDates();
  const f=$('#booking');f.reset();$('#rentName').textContent=item[1];f.size.replaceChildren(new Option(item[3],item[3]));for(const k of ['start','end','event'])f.elements[k].min=today();$('#bookStatus').textContent='';f.querySelector('button').disabled=false;$('#rent').showModal();
}
$('#booking').oninput=()=>{const f=$('#booking');f.end.min=f.start.value||today();f.event.min=f.start.value||today();f.event.max=f.end.value;$('#bookStatus').textContent=''};
function openMakeupBooking(){
  const f=$('#makeup-form');f.reset();f.elements.slot.min=today()+'T00:00';f.querySelector('button').disabled=false;$('#makeup-status').textContent='';$('#makeup-dialog').showModal();
}
$('#makeup-book').onclick=openMakeupBooking;
$('[data-makeup-book]').onclick=openMakeupBooking;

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

function submitRequest(endpoint,status,extra){return async e=>{e.preventDefault();const f=e.target,b=f.querySelector('button');b.disabled=true;
  try{const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...Object.fromEntries(new FormData(f)),...extra()})});
    const data=await res.json();$(status).textContent=data.message;if(!res.ok)b.disabled=false;
  }catch{$(status).textContent='Could not save the request. Please try again.';b.disabled=false}
}}
$('#booking').onsubmit=submitRequest('request','#bookStatus',()=>({item:selected[0]}));
$('#makeup-form').onsubmit=submitRequest('appointment','#makeup-status',()=>({}));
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
    $('#cards').querySelectorAll('[data-item]').forEach(updateAvailability);
    if($('#rent').open)showReservedDates();
  } catch {
    // Keep the last availability until the server responds again.
  } finally {refreshing=false}
}
window.addEventListener('focus',refreshAvailability);
setInterval(refreshAvailability,4000);
display(current);render();film(1);
