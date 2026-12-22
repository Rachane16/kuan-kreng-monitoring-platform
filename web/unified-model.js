(function(root){'use strict';
const domains={kuankreng:{name:'พรุควนเคร็ง',bounds:[99.8,7.6,100.4,8.4]},thailand:{name:'ประเทศไทย',bounds:[97,5,106,21]},regional:{bounds:[90,-12,142,26]}};
function route(url){const u=new URL(url,'http://localhost'),mode=u.searchParams.get('mode');if(mode==='thailand'||mode==='kuankreng')return mode;return ['#overview','#air','#fire','#smoke','#about'].includes(u.hash)||['date','source','smoke_case'].some(k=>u.searchParams.has(k))?'kuankreng':'selection';}
function frame(frames,time,explicit=false){if(!frames?.length)return null;const t=Date.parse(time),exact=frames.find(f=>Date.parse(f.valid_time_utc)===t);if(exact||explicit)return exact||null;return frames.reduce((a,b)=>Math.abs(Date.parse(a.valid_time_utc)-t)<Math.abs(Date.parse(b.valid_time_utc)-t)?a:b);}
function visibleFire(features,time,date,regional=false){const t=Date.parse(time);return features.filter(f=>Date.parse(f.properties.acquired_utc)<=t&&f.properties.thai_date===date&&(regional||f.properties.inside_thailand));}
const api={domains,route,frame,visibleFire};if(typeof module==='object'&&module.exports)module.exports=api;else root.UnifiedModel=api;
})(globalThis);
