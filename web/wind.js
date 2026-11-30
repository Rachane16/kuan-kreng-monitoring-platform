/* U/V interpolation and Leaflet particle overlay adapted from RMWeather's
   assets/map-engine.js. V2 uses hourly NOAA run metadata, not its gateway snapshot. */
(function(root){
  'use strict';
  function selectSource({choice='auto',time,interacted=false,now=Date.now()}={}){
    if(choice==='forecast'||choice==='onedata')return choice;
    return interacted&&Number.isFinite(Date.parse(time))&&Math.abs(Date.parse(time)-Number(new Date(now)))>24*3600000?'forecast':'onedata';
  }
  function arrowShape(dx,dy,speed){
    const n=Math.hypot(dx,dy);if(!n||!Number.isFinite(speed)||speed<.05)return null;
    const x=dx/n,y=dy/n,length=Math.min(11,6+Math.sqrt(speed)),head=Math.min(2.8,length*.28),half=length/2;
    return {tail:[-x*half,-y*half],tip:[x*half,y*half],left:[x*(half-head)-y*head*.55,y*(half-head)+x*head*.55],right:[x*(half-head)+y*head*.55,y*(half-head)-x*head*.55]};
  }
  function validate(data){
    if(!['noaa_gfs_10m_wind','onedata_gfs_10m_wind'].includes(data?.dataset_id)||data.native_resolution_degrees!==.25||data.height_m!==10||data.unit!=='m/s'||data.row_order!=='south_to_north'||data.column_order!=='west_to_east'||data.flattening!=='row_major')throw Error('Invalid GFS wind contract');
    for(const axis of [data.latitudes,data.longitudes])if(!Array.isArray(axis)||axis.length<2||axis.some((v,i)=>!Number.isFinite(v)||i&&Math.abs(v-axis[i-1]-.25)>1e-6))throw Error('Invalid GFS axes');
    if(!Array.isArray(data.frames)||data.frames.length<(data.dataset_id==='onedata_gfs_10m_wind'?1:2))throw Error('Missing GFS frames');
    const size=data.latitudes.length*data.longitudes.length,run=Date.parse(data.model_run_time);
    if(!Number.isFinite(run))throw Error('Missing model run');
    data.frames.forEach((f,i)=>{
      if(f.model_run_time!==data.model_run_time||!Number.isInteger(f.forecast_hour)||Date.parse(f.valid_time)!==run+f.forecast_hour*3600000||i&&Date.parse(f.valid_time)-Date.parse(data.frames[i-1].valid_time)!==3600000)throw Error('Inconsistent GFS valid times');
      if(![f.u,f.v].every(a=>Array.isArray(a)&&a.length===size&&a.every(v=>v===null||Number.isFinite(v)&&Math.abs(v)<150)))throw Error('Invalid GFS vector arrays');
    });
    return data;
  }
  function vector(u,v){
    if(!Number.isFinite(u)||!Number.isFinite(v))return null;
    const speed=Math.hypot(u,v);return {u,v,speed,direction:speed<.05?null:(Math.atan2(-u,-v)*180/Math.PI+360)%360};
  }
  function sample(frame,data,lon,lat){
    if(!frame||![lon,lat].every(Number.isFinite))return null;
    const ys=data.latitudes,xs=data.longitudes;
    if(lon<xs[0]||lon>xs.at(-1)||lat<ys[0]||lat>ys.at(-1))return null;
    const x=Math.min(xs.length-2,Math.floor((lon-xs[0])/.25)),y=Math.min(ys.length-2,Math.floor((lat-ys[0])/.25)),a=(lon-xs[x])/.25,b=(lat-ys[y])/.25,n=xs.length;
    const indexes=[y*n+x,y*n+x+1,(y+1)*n+x,(y+1)*n+x+1],weights=[(1-a)*(1-b),a*(1-b),(1-a)*b,a*b];
    const get=field=>{const values=indexes.map(i=>field[i]);return values.some((v,i)=>weights[i]>1e-12&&!Number.isFinite(v))?null:values.reduce((s,v,i)=>s+(weights[i]>1e-12?v*weights[i]:0),0);};
    const u=get(frame.u),v=get(frame.v);return vector(u,v);
  }
  function frameAt(data,time){
    const t=Date.parse(time);if(!Number.isFinite(t)||!data)return null;
    const exact=data.frames.find(f=>Date.parse(f.valid_time)===t);if(exact)return exact;
    const before=data.frames.findLast(f=>Date.parse(f.valid_time)<t),after=data.frames.find(f=>Date.parse(f.valid_time)>t);
    if(!before||!after||before.model_run_time!==after.model_run_time||Date.parse(after.valid_time)-Date.parse(before.valid_time)>3600000)return null;
    const a=(t-Date.parse(before.valid_time))/(Date.parse(after.valid_time)-Date.parse(before.valid_time));
    const mix=(xs,ys)=>xs.map((x,i)=>Number.isFinite(x)&&Number.isFinite(ys[i])?x+(ys[i]-x)*a:null);
    return {valid_time:new Date(t).toISOString(),model_run_time:before.model_run_time,u:mix(before.u,after.u),v:mix(before.v,after.v),interpolated:true};
  }
  function attach(map,data){
    if(data)validate(data);
    const pane=map.createPane('windParticles');pane.style.zIndex=460;pane.style.pointerEvents='none';
    const canvas=L.DomUtil.create('canvas','wind-particle-canvas',pane),ctx=canvas.getContext('2d');canvas.setAttribute('aria-hidden','true');
    let enabled=false,frame=null,particles=[],raf=0,last=0,moving=false;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    function clear(){ctx.clearRect(0,0,canvas.width,canvas.height);particles=[];}
    function resize(){const s=map.getSize(),dpr=Math.min(devicePixelRatio||1,2);canvas.width=s.x*dpr;canvas.height=s.y*dpr;canvas.style.width=s.x+'px';canvas.style.height=s.y+'px';ctx.setTransform(dpr,0,0,dpr,0,0);L.DomUtil.setPosition(canvas,map.containerPointToLayerPoint([0,0]));clear();}
    const seed=()=>{const s=map.getSize(),p=map.containerPointToLatLng([Math.random()*s.x,Math.random()*s.y]);return {lat:p.lat,lon:p.lng,age:Math.random()*60};};
    function animate(now){
      raf=0;if(!enabled||!frame||document.hidden)return;
      raf=requestAnimationFrame(animate);if(moving||now-last<45)return;
      const dt=Math.min((now-last)/1000||.045,.09);last=now;
      const {x:w,y:h}=map.getSize();ctx.clearRect(0,0,w,h);
      const count=Math.min(w<700?180:440,Math.floor(w*h/1600));while(particles.length<count)particles.push(seed());
      const paths=[new Path2D(),new Path2D(),new Path2D()];
      const acceleration=2400/2**Math.max(0,map.getZoom()-8);
      particles.forEach((p,i)=>{const v=sample(frame,data,p.lon,p.lat);if(!v||p.age++>90||v.speed<.05){particles[i]=seed();return;}
        const a=map.latLngToContainerPoint([p.lat,p.lon]);p.lon+=v.u*dt*acceleration/(111320*Math.cos(p.lat*Math.PI/180));p.lat+=v.v*dt*acceleration/111320;
        const b=map.latLngToContainerPoint([p.lat,p.lon]);if(b.x<0||b.y<0||b.x>w||b.y>h){particles[i]=seed();return;}
        const path=paths[v.speed<4?0:v.speed<8?1:2],g=arrowShape(b.x-a.x,b.y-a.y,v.speed);if(!g)return;
        path.moveTo(a.x+g.tail[0],a.y+g.tail[1]);path.lineTo(a.x+g.tip[0],a.y+g.tip[1]);
        path.moveTo(a.x+g.left[0],a.y+g.left[1]);path.lineTo(a.x+g.tip[0],a.y+g.tip[1]);path.lineTo(a.x+g.right[0],a.y+g.right[1]);
      });
      ctx.lineWidth=.85;ctx.lineCap='round';ctx.lineJoin='round';['#377fba','#159caa','#7b69b4'].forEach((c,i)=>{ctx.strokeStyle=c;ctx.stroke(paths[i]);});
      if(reduced.matches){cancelAnimationFrame(raf);raf=0;}
    }
    function start(){if(!raf&&enabled&&frame&&!document.hidden)raf=requestAnimationFrame(animate);}
    function setTime(time){const next=data?frameAt(data,time):null;if(next!==frame){frame=next;clear();}start();return frame;}
    function toggle(on){enabled=!!on;canvas.hidden=!enabled;if(!enabled){cancelAnimationFrame(raf);raf=0;clear();}else start();}
    const visibility=()=>{if(document.hidden){cancelAnimationFrame(raf);raf=0;}else start();};document.addEventListener('visibilitychange',visibility);
    map.on('movestart',()=>{moving=true;clear();});map.on('moveend zoomend resize',()=>{moving=false;resize();start();});resize();toggle(false);
    return {setTime,toggle,setData:value=>{if(value)validate(value);data=value;frame=null;clear();},setOpacity:value=>canvas.style.opacity=String(Math.max(0,Math.min(1,value))),sample:(lon,lat)=>data?sample(frame,data,lon,lat):null,
      get available(){return !!frame;},get frame(){return frame;},destroy(){cancelAnimationFrame(raf);document.removeEventListener('visibilitychange',visibility);canvas.remove();}};
  }
  const api={validate,vector,sample,frameAt,attach,selectSource,arrowShape};if(typeof module==='object'&&module.exports)module.exports=api;else root.GFSWind=api;
})(typeof globalThis==='undefined'?this:globalThis);
