let products=[];
let bag=JSON.parse(localStorage.getItem("ah-bag")||"[]");
const $=selector=>document.querySelector(selector);
let quoteVersion=0;
let toastTimeout;

function escapeHtml(value){
  return String(value??"").replace(/[&<>"']/g,character=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[character]));
}

function toast(message){
  const target=$("#toast");
  target.textContent=message;
  target.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout=setTimeout(()=>target.classList.remove("show"),4000);
}

function renderBag(){
  $("#bag-count").textContent=bag.reduce((sum,item)=>sum+item.qty,0);
  $("#bag-items").innerHTML=bag.length?bag.map(item=>{const photo=Array.isArray(item.photos)?item.photos[0]:null;return `<div class="bag-item">${photo?`<img class="bag-item-image" src="${escapeHtml(photo)}" alt="" />`:`<span class="bag-item-image bag-item-placeholder"></span>`}<div class="bag-item-copy">${escapeHtml(item.name)}<small>$${item.price} × ${item.qty}</small></div><button class="remove-item" data-remove="${escapeHtml(item.id)}">Remove</button></div>`}).join(""):`<p class="fine-print">Your cart is empty.</p>`;
  const version=++quoteVersion;
  $("#bag-total").textContent=bag.length?"Calculating…":"$0";
  $("#bag-shipping").textContent=bag.length?"Calculating…":"—";
  if(bag.length)fetch("/api/shipping-quote",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({items:bag.map(item=>({id:item.id,quantity:item.qty}))})}).then(async response=>{if(!response.ok)throw new Error(await response.text());return response.json()}).then(quote=>{if(version!==quoteVersion)return;$("#bag-shipping").textContent="$"+(quote.shippingCents/100).toFixed(2);$("#bag-total").textContent="$"+(quote.totalCents/100).toFixed(2)}).catch(()=>{if(version!==quoteVersion)return;$("#bag-shipping").textContent="Calculated at checkout";$("#bag-total").textContent="—"});
}

function updateAddButton(product){
  const button=$("#product-detail [data-add]");
  if(!button)return;
  const inBag=bag.find(item=>String(item.id)===String(product.id));
  const remaining=Number(product.stock)-Number(inBag?.qty||0);
  button.disabled=remaining<=0;
  button.innerHTML=Number(product.stock)<=0?"Sold out":remaining<=0?"All available in bag":'Add to bag <span>+</span>';
}

async function loadProduct(){
  const id=new URLSearchParams(location.search).get("id");
  const response=await fetch("/api/products");
  if(!response.ok)return showMissing();
  products=await response.json();
  const product=products.find(item=>String(item.id)===id);
  if(!product)return showMissing();

  document.title=`${product.name} · After Hours Crafts`;
  const photos=Array.isArray(product.photos)?product.photos:[];
  $("#product-detail").innerHTML=`<article class="product-detail"><div class="product-gallery">${photos.length?`<div class="product-gallery-main" data-index="0"><img src="${escapeHtml(photos[0])}" alt="${escapeHtml(product.name)}" />${photos.length>1?`<button class="gallery-button prev" data-direction="-1" aria-label="Previous photo">←</button><button class="gallery-button next" data-direction="1" aria-label="Next photo">→</button>`:""}</div><div class="gallery-thumbs">${photos.map((photo,index)=>`<button class="${index===0?"active":""}" data-photo="${index}" aria-label="View photo ${index+1}"><img src="${escapeHtml(photo)}" alt="" /></button>`).join("")}</div>`:`<div class="product-gallery-main"></div>`}</div><div class="product-copy"><p class="eyebrow">${escapeHtml(product.category)}</p><h1>${escapeHtml(product.name)}</h1><p class="product-price">$${product.price}</p>${product.description?`<p class="product-long-description">${escapeHtml(product.description)}</p>`:""}${product.dimensions?`<p class="product-dimensions"><strong>Dimensions</strong> ${escapeHtml(product.dimensions)}</p>`:""}<p class="stock-note">${product.stock>0?`${product.stock} available`:"Currently sold out"}</p><button class="button button-pink" data-add="${escapeHtml(product.id)}" ${product.stock>0?"":"disabled"}>Add to bag <span>+</span></button></div></article>`;
  const inBag=bag.find(item=>String(item.id)===id);
  if(inBag && Number(inBag.qty)>Number(product.stock)){
    inBag.qty=Math.max(0,Number(product.stock));
    bag=bag.filter(item=>item.qty>0);
    localStorage.setItem("ah-bag",JSON.stringify(bag));
    renderBag();
    toast("Your bag was updated to match current availability.");
  }
  updateAddButton(product);
}

function showMissing(){
  $("#product-detail").innerHTML="<h1>We couldn't find that product.</h1><p>It may no longer be available.</p>";
}

async function beginCheckout(){
  if(!bag.length){toast("Your bag is empty.");return}
  const button=$("#checkout-btn"),label=button.innerHTML;button.disabled=true;button.textContent="Opening checkout…";
  try{
    const response=await fetch("/api/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({items:bag.map(item=>({id:item.id,quantity:item.qty}))})});
    if(!response.ok)throw new Error(await response.text());
    location.href=(await response.json()).url;
  }catch(error){toast(error.message||"Checkout could not be opened.");button.disabled=false;button.innerHTML=label}
}

document.addEventListener("click",event=>{
  const direction=event.target.closest("[data-direction]");
  const thumb=event.target.closest("[data-photo]");
  if(direction||thumb){
    const gallery=$(".product-gallery-main"),buttons=[...document.querySelectorAll("[data-photo]")],photos=buttons.map(button=>button.querySelector("img").src);
    let index=thumb?Number(thumb.dataset.photo):(Number(gallery.dataset.index)+Number(direction.dataset.direction)+photos.length)%photos.length;
    gallery.dataset.index=index;
    gallery.querySelector("img").src=photos[index];
    buttons.forEach((button,buttonIndex)=>button.classList.toggle("active",buttonIndex===index));
  }
  const add=event.target.closest("[data-add]");
  if(add){
    const product=products.find(item=>String(item.id)===add.dataset.add);
    if(!product)return;
    const found=bag.find(item=>String(item.id)===String(product.id));
    if(Number(found?.qty||0)>=Number(product.stock)){toast("No more of this item are available.");updateAddButton(product);return}
    found?found.qty++:bag.push({...product,qty:1});
    localStorage.setItem("ah-bag",JSON.stringify(bag));
    renderBag();
    updateAddButton(product);
    toast(`✓ ${product.name} added to your bag`);
  }
  const remove=event.target.closest("[data-remove]");
  if(remove){bag=bag.filter(item=>item.id!=remove.dataset.remove);localStorage.setItem("ah-bag",JSON.stringify(bag));renderBag();const product=products.find(item=>String(item.id)===remove.dataset.remove);if(product)updateAddButton(product)}
  if(event.target.closest("#bag-btn")){$("#bag-panel").classList.add("open");document.body.style.overflow="hidden"}
  if(event.target.closest(".close-panel")||event.target.classList.contains("overlay")){$("#bag-panel").classList.remove("open");document.body.style.overflow=""}
  if(event.target.closest(".menu-toggle"))$(".site-header nav")?.classList.toggle("open");
});

$("#checkout-btn").addEventListener("click",beginCheckout);
renderBag();
loadProduct();
