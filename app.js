let products=[];
let shopStatus="loading";
let bag=JSON.parse(localStorage.getItem("ah-bag")||"[]");
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
let toastTimeout;
function toast(message){const target=$("#toast");if(!target)return;target.textContent=message;target.classList.add("show");clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>target.classList.remove("show"),4000)}
function renderProducts(filter="all"){
  const grid=$("#product-grid");if(!grid)return;
  if(shopStatus!=="ready"){grid.innerHTML=`<p class="shop-message" role="status">${shopStatus==="loading"?"Loading the shop…":"The shop is unavailable right now. Please try again later."}</p>`;return}
  const visible=products.filter(p=>filter==="all"||p.category===filter);
  grid.innerHTML=visible.length?visible.map(p=>{const photos=Array.isArray(p.photos)?p.photos:[],detailUrl=`/product.html?id=${encodeURIComponent(p.id)}`;return `<article class="product"><div class="product-image ${photos.length?"has-photos":""} ${Number(p.stock)<=0?"is-sold-out":""}" data-carousel="${p.id}" data-index="0" style="--shape:${p.color};--tilt:${p.tilt}"><a class="product-detail-hit" href="${detailUrl}" aria-label="View ${p.name}"></a>${photos[0]?`<img src="${photos[0]}" alt="${p.name}" loading="lazy" decoding="async" />`:""}${Number(p.stock)<=0?`<span class="sold-out-badge">sold out</span>`:""}${photos.length>1?`<button class="carousel-prev" data-carousel-prev="${p.id}" aria-label="Previous photo">←</button><button class="carousel-next" data-carousel-next="${p.id}" aria-label="Next photo">→</button>`:""}</div><div class="product-info"><a href="${detailUrl}">${p.name}</a><small>$${p.price}</small></div></article>`}).join(""):'<p class="shop-message" role="status">No items in this category right now.</p>'
}
function renderBag(){Bag.render(bag)}
function closePanels(){$$(".overlay.open").forEach(panel=>panel.classList.remove("open"));document.body.style.overflow=""}
function openPanel(id){const panel=$(id);if(panel){panel.classList.add("open");document.body.style.overflow="hidden"}}
async function beginCheckout(){
  if(!bag.length){toast("Your bag is empty.");return}
  const button=$("#checkout-btn"),label=button.innerHTML;button.disabled=true;button.textContent="Opening checkout…";
  try{
    const response=await fetch("/api/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(Bag.payload(bag))});
    if(!response.ok)throw new Error(await response.text());
    location.href=(await response.json()).url;
  }catch(error){toast(error.message||"Checkout could not be opened.");button.disabled=false;button.innerHTML=label}
}
// Keep similar items (e.g. every "Mini Backpack- …") next to each other.
const CATEGORY_ORDER=["accessories","clothing","home-decor"];
function groupProducts(list){const base=p=>String(p.name).split("-")[0].trim().toLowerCase();const rank=p=>{const i=CATEGORY_ORDER.indexOf(p.category);return i<0?CATEGORY_ORDER.length:i};const soldOut=p=>Number(p.stock)>0?0:1;return [...list].sort((a,b)=>soldOut(a)-soldOut(b)||rank(a)-rank(b)||base(a).localeCompare(base(b))||String(a.name).localeCompare(String(b.name)))}
renderProducts();renderBag();
fetch("/api/products").then(response=>response.ok?response.json():Promise.reject()).then(data=>{
  if(!Array.isArray(data))throw new Error("Invalid product response");
  products=groupProducts(data);shopStatus=data.length?"ready":"unavailable";
  renderProducts($(".filter.active")?.dataset.filter||"all");
}).catch(()=>{shopStatus="unavailable";renderProducts($(".filter.active")?.dataset.filter||"all")});
document.addEventListener("click",event=>{
  const remove=event.target.closest("[data-remove-index]");
  if(remove){bag.splice(Number(remove.dataset.removeIndex),1);localStorage.setItem("ah-bag",JSON.stringify(bag));renderBag()}
  const next=event.target.closest("[data-carousel-next]"),prev=event.target.closest("[data-carousel-prev]");
  if(next||prev){const button=next||prev,product=products.find(item=>item.id===(button.dataset.carouselNext||button.dataset.carouselPrev)),image=button.closest("[data-carousel]"),photos=product?.photos||[];if(product&&photos.length){let index=Number(image.dataset.index)||0;index=(index+(next?1:-1)+photos.length)%photos.length;image.dataset.index=index;image.querySelector("img").src=photos[index]}}
  if(event.target.closest("#bag-btn"))openPanel("#bag-panel");
  if(event.target.closest(".close-panel")||event.target.classList.contains("overlay"))closePanels();
  if(event.target.closest("#search-btn"))toast("Search is coming soon — try browsing the shop.");
  const filter=event.target.closest(".filter");
  if(filter){$$(".filter").forEach(item=>item.classList.remove("active"));filter.classList.add("active");renderProducts(filter.dataset.filter)}
  if(event.target.closest(".menu-toggle"))$(".site-header nav")?.classList.toggle("open");
});
$("#checkout-btn")?.addEventListener("click",beginCheckout);
document.addEventListener("change",event=>{if(event.target.name==="fulfillment"){Bag.setFulfillment(event.target.value);renderBag()}});
if(new URLSearchParams(location.search).get("checkout")==="success"){history.replaceState({},"",location.pathname+location.hash);setTimeout(()=>toast("Checkout returned. Payment confirmation may still be processing."),200)}
const calendarDays=$("#calendar-days");
if(calendarDays){
  const today=new Date();let shown=new Date(today.getFullYear(),today.getMonth(),1),chosen=null;
  function renderCalendar(){const year=shown.getFullYear(),month=shown.getMonth(),first=new Date(year,month,1).getDay(),last=new Date(year,month+1,0).getDate();$("#month-label").textContent=shown.toLocaleDateString("en-US",{month:"long",year:"numeric"});calendarDays.innerHTML="";for(let i=0;i<first;i++)calendarDays.innerHTML+="<span></span>";for(let day=1;day<=last;day++){const date=new Date(year,month,day),past=date<new Date(today.getFullYear(),today.getMonth(),today.getDate()),weekend=date.getDay()===0||date.getDay()===6;calendarDays.innerHTML+=`<button ${past||weekend?"disabled":""} data-day="${day}" class="${chosen&&chosen.getTime()===date.getTime()?"selected":""}">${day}</button>`}}
  renderCalendar();$("#prev-month").onclick=()=>{shown.setMonth(shown.getMonth()-1);renderCalendar()};$("#next-month").onclick=()=>{shown.setMonth(shown.getMonth()+1);renderCalendar()};calendarDays.addEventListener("click",event=>{if(!event.target.dataset.day)return;chosen=new Date(shown.getFullYear(),shown.getMonth(),event.target.dataset.day);$("#selected-date").textContent=chosen.toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"});$("#reserve-btn").disabled=false;renderCalendar()});$("#reserve-btn").onclick=()=>toast("Date noted! We'll email you to confirm your session.");
}
