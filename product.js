let products=[];
let bag=JSON.parse(localStorage.getItem("ah-bag")||"[]");
const $=selector=>document.querySelector(selector);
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

function renderBag(){Bag.render(bag)}

function inBagCount(id){return bag.filter(item=>String(item.id)===String(id)).reduce((sum,item)=>sum+Number(item.qty),0)}

function choicesHtml(product){
  const options=Array.isArray(product.choice_options)?product.choice_options:[];
  if(!options.length)return "";
  return `<fieldset class="product-choice" id="product-choice"><legend>Choose one <span>(required)</span></legend>${options.map(option=>`<label><input type="radio" name="product-choice" value="${escapeHtml(option)}" required /> ${escapeHtml(option)}</label>`).join("")}<p class="product-choice-error" id="product-choice-error" role="alert"></p></fieldset>`;
}

function noteHtml(product){
  const prompt=String(product.note_prompt||"").trim();
  if(!prompt)return "";
  const required=Boolean(Number(product.note_required));
  return `<label class="product-note" id="product-note"><span>${escapeHtml(prompt)} <em>${required?"(required)":"(optional)"}</em></span><textarea id="product-note-input" maxlength="200" rows="2"></textarea><span class="product-choice-error" id="product-note-error" role="alert"></span></label>`;
}

function updateAddButton(product){
  const button=$("#product-detail [data-add]");
  if(!button)return;
  const remaining=Number(product.stock)-inBagCount(product.id);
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
  $("#product-detail").innerHTML=`<article class="product-detail"><div class="product-gallery">${photos.length?`<div class="product-gallery-main" data-index="0"><img src="${escapeHtml(photos[0])}" alt="${escapeHtml(product.name)}" />${photos.length>1?`<button class="gallery-button prev" data-direction="-1" aria-label="Previous photo">←</button><button class="gallery-button next" data-direction="1" aria-label="Next photo">→</button>`:""}</div><div class="gallery-thumbs">${photos.map((photo,index)=>`<button class="${index===0?"active":""}" data-photo="${index}" aria-label="View photo ${index+1}"><img src="${escapeHtml(photo)}" alt="" loading="lazy" decoding="async" /></button>`).join("")}</div>`:`<div class="product-gallery-main"></div>`}</div><div class="product-copy"><p class="eyebrow">${escapeHtml(product.category)}</p><h1>${escapeHtml(product.name)}</h1><p class="product-price">$${product.price}</p>${product.description?`<p class="product-long-description">${escapeHtml(product.description)}</p>`:""}${product.dimensions?`<p class="product-dimensions"><strong>Dimensions</strong> ${escapeHtml(product.dimensions)}</p>`:""}<p class="stock-note">${product.stock>0?`${product.stock} available`:"Currently sold out"}</p>${product.stock>0?choicesHtml(product)+noteHtml(product):""}<button class="button button-pink" data-add="${escapeHtml(product.id)}" ${product.stock>0?"":"disabled"}>Add to bag <span>+</span></button></div></article>`;
  if(inBagCount(id)>Number(product.stock)){
    let allowed=Math.max(0,Number(product.stock));
    for(const item of bag.filter(item=>String(item.id)===id)){item.qty=Math.min(Number(item.qty),allowed);allowed-=item.qty}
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
    const response=await fetch("/api/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(Bag.payload(bag))});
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
    if(inBagCount(product.id)>=Number(product.stock)){toast("No more of this item are available.");updateAddButton(product);return}
    const options=Array.isArray(product.choice_options)?product.choice_options:[];
    const picked=document.querySelector('input[name="product-choice"]:checked')?.value||"";
    if(options.length&&!options.includes(picked)){
      const error=$("#product-choice-error");
      if(error)error.textContent=`Please choose ${options.join(" or ").toLowerCase()} before adding to your bag.`;
      $("#product-choice")?.classList.add("needs-choice");
      return;
    }
    const notePrompt=String(product.note_prompt||"").trim();
    const note=notePrompt?($("#product-note-input")?.value||"").replace(/\s+/g," ").trim().slice(0,200):"";
    if(notePrompt&&Number(product.note_required)&&!note){
      const error=$("#product-note-error");
      if(error)error.textContent=`Please fill in “${notePrompt}” before adding to your bag.`;
      $("#product-note")?.classList.add("needs-choice");
      return;
    }
    const found=bag.find(item=>String(item.id)===String(product.id)&&(item.choice||"")===picked&&(item.note||"")===note);
    found?found.qty++:bag.push({id:product.id,name:product.name,price:product.price,photos:product.photos,choice:picked,note,qty:1});
    localStorage.setItem("ah-bag",JSON.stringify(bag));
    renderBag();
    updateAddButton(product);
    toast(`✓ ${product.name}${picked?` (${picked})`:""} added to your bag`);
  }
  const remove=event.target.closest("[data-remove-index]");
  if(remove){const [removed]=bag.splice(Number(remove.dataset.removeIndex),1);localStorage.setItem("ah-bag",JSON.stringify(bag));renderBag();const product=products.find(item=>String(item.id)===String(removed?.id));if(product)updateAddButton(product)}
  if(event.target.closest("#bag-btn")){$("#bag-panel").classList.add("open");document.body.style.overflow="hidden"}
  if(event.target.closest(".close-panel")||event.target.classList.contains("overlay")){$("#bag-panel").classList.remove("open");document.body.style.overflow=""}
  if(event.target.closest(".menu-toggle"))$(".site-header nav")?.classList.toggle("open");
});

$("#checkout-btn").addEventListener("click",beginCheckout);
document.addEventListener("input",event=>{if(event.target.id==="product-note-input"){$("#product-note")?.classList.remove("needs-choice");const error=$("#product-note-error");if(error)error.textContent=""}});
document.addEventListener("change",event=>{
  if(event.target.name==="fulfillment"){Bag.setFulfillment(event.target.value);renderBag()}
  if(event.target.id==="product-note-input"){$("#product-note")?.classList.remove("needs-choice");const error=$("#product-note-error");if(error)error.textContent=""}
  if(event.target.name==="product-choice"){$("#product-choice")?.classList.remove("needs-choice");const error=$("#product-choice-error");if(error)error.textContent=""}
});
renderBag();
loadProduct();
