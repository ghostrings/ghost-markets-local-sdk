'use strict';
const byId=id=>document.getElementById(id);
function page(which){
 const trade=which==='token';
 document.body.dataset.page=which;
 byId('launch-form').hidden=trade;
 byId('trade-form').hidden=!trade;
 byId('route-heading').textContent=trade?'Trade the local market':'Create a local market';
 for(const key of ['create','token']){
  const button=byId('route-'+key);
  if(key===which)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
 }
}
byId('route-create').addEventListener('click',()=>page('create'));
byId('route-token').addEventListener('click',()=>page('token'));
for(const form of document.querySelectorAll('form'))form.addEventListener('submit',event=>event.preventDefault());
page('create');
