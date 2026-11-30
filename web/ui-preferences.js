/* A local display preference and a live clock, separate from data timestamps. */
(function(root){
 'use strict';
 function clockParts(value=new Date()){
  const date=new Date(value),options={timeZone:'Asia/Bangkok'};
  return {date:new Intl.DateTimeFormat('th-TH',{...options,day:'numeric',month:'short',year:'numeric'}).format(date),
   time:new Intl.DateTimeFormat('en-GB',{...options,hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(date),iso:date.toISOString()};
 }
 function storedTheme(value){return value==='dark'?'dark':'light';}
 function start(doc,win){
  let theme='light';try{theme=storedTheme(win.localStorage.getItem('kuankreng-theme'));}catch{}
  doc.documentElement.dataset.theme=theme;
  function init(){
   const button=doc.getElementById('theme-toggle'),date=doc.getElementById('current-date'),clock=doc.getElementById('current-time');
   function reflect(){const dark=theme==='dark';doc.documentElement.dataset.theme=theme;button.setAttribute('aria-pressed',String(dark));button.setAttribute('aria-label',dark?'เปลี่ยนเป็นโหมดสว่าง':'เปลี่ยนเป็นโหมดมืด');button.title=button.getAttribute('aria-label');}
   button.addEventListener('click',()=>{theme=theme==='dark'?'light':'dark';reflect();try{win.localStorage.setItem('kuankreng-theme',theme);}catch{}});
   function tick(){const parts=clockParts();date.textContent=parts.date;clock.textContent=parts.time;clock.dateTime=parts.iso;}
   reflect();tick();win.setInterval(tick,1000);
  }
  if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',init,{once:true});else init();
 }
 const api={clockParts,storedTheme,start};if(typeof module==='object'&&module.exports)module.exports=api;else{root.KKPreferences=api;start(document,window);}
})(typeof globalThis==='undefined'?this:globalThis);
