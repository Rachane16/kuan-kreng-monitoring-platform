/* SVG drop-line charts with true zero baselines and explicit missing days. */
(function(root){
  'use strict';
  const NS='http://www.w3.org/2000/svg';
  const availableRows=rows=>rows.filter(row=>Number.isFinite(row.value)&&row.value>=0&&row.state!=='missing');
  const fireRows=rows=>availableRows(rows).filter(row=>row.observations>0);
  function layout(rows,width=720,height=240,count=false){
    const left=count?88:57,right=18,top=25,base=height-38,inner=width-left-right;
    const observed=rows.map(r=>r.value).filter(v=>Number.isFinite(v)&&v>=0);
    const largest=Math.max(count?4:1,...observed),power=10**Math.floor(Math.log10(largest)),scaled=largest/power;
    const maximum=count?(largest>15?18:Math.min(15,Math.ceil(largest/2)*2)):(scaled<=1?1:scaled<=2?2:scaled<=5?5:10)*power;
    const ticks=count?[...Array.from({length:Math.floor(Math.min(maximum,14)/2)+1},(_,i)=>i*2),...(maximum>=15?[15]:[]),...(maximum>15?[18]:[])]:Array.from({length:5},(_,i)=>maximum*i/4);
    return {width,height,left,right,top,base,maximum,ticks,step:inner/Math.max(1,rows.length),points:rows.map((r,i)=>({date:r.date,x:left+(i+.5)*inner/Math.max(1,rows.length),y:Number.isFinite(r.value)&&r.value>=0?base-(count&&r.value>15?maximum:r.value)/maximum*(base-top):null,overflow:count&&r.value>15,row:r}))};
  }
  function svg(tag,attrs={},text){const el=document.createElementNS(NS,tag);for(const [key,value]of Object.entries(attrs))el.setAttribute(key,value);if(text!==undefined)el.textContent=text;return el;}
  function render(holder,rows,{unit='',selectedDate='',color='#6f9e69',onSelect=()=>{},onInspect=()=>{},dateText=d=>d,format=n=>String(n),emptyMessage='ไม่มีข้อมูลในช่วงที่เลือก'}={}){
    holder.replaceChildren();
    if(!rows.length){const empty=document.createElement('p');empty.className='chart-empty';empty.textContent=emptyMessage;holder.append(empty);return;}
    const width=Math.max(420,holder.clientWidth,rows.length*(unit==='รายการ'?52:26)),height=204,l=layout(rows,width,height,unit==='รายการ');
    const axis=svg('svg',{width:l.left,height,viewBox:`0 0 ${l.left} ${height}`,class:'plot-y-axis','aria-hidden':'true'});
    const chart=svg('svg',{width,height,viewBox:`0 0 ${width} ${height}`,role:'group','aria-label':holder.getAttribute('aria-label')||'กราฟข้อมูลรายวัน'});
    for(const value of l.ticks){
      const y=l.base-value/l.maximum*(l.base-l.top);
      chart.append(svg('line',{x1:l.left,x2:width-l.right,y1:y,y2:y,class:'plot-grid'}));
      axis.append(svg('text',{x:l.left-10,y:y+4,'text-anchor':'end',class:'plot-axis-label'},unit==='รายการ'&&value===18?'มากกว่า 15':new Intl.NumberFormat('en-US',{maximumFractionDigits:value<10?1:0,notation:value>=100000?'compact':'standard'}).format(value)));
    }
    l.points.forEach((point,index)=>{
      const r=point.row,known=point.y!==null,title=`${dateText(r.date)} · ${known?format(r.value):'ไม่มีข้อมูล'}${known?' '+unit:''}${r.source?' · '+r.source.toUpperCase():''}${r.state==='partial'?' · ข้อมูลบางส่วน':''}`;
      const group=svg('g',{class:`drop-point${r.date===selectedDate?' selected':''}${r.state==='partial'?' partial':''}`,'data-date':r.date,role:'button',tabindex:'0','aria-label':title,'aria-pressed':String(r.date===selectedDate)});
      group.append(svg('title',{},title));group.append(svg('rect',{x:point.x-l.step/2,y:l.top,width:l.step,height:l.base-l.top+10,class:'plot-hitbox'}));
      if(known){group.append(svg('line',{x1:point.x,x2:point.x,y1:point.y,y2:l.base,class:'drop-line',stroke:color}));group.append(svg('circle',{cx:point.x,cy:point.y,r:r.date===selectedDate?4.5:3.3,fill:color}));}
      else group.append(svg('text',{x:point.x,y:l.base+4,'text-anchor':'middle',class:'plot-empty-label'},'–'));
      group.addEventListener('click',()=>onSelect(r.date));group.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect(r.date);}});
      const inspect=()=>{onInspect(title);tooltip.textContent=title;tooltip.hidden=false;tooltip.style.left=Math.max(10,Math.min(holder.clientWidth-tooltip.offsetWidth-10,point.x-scroll.scrollLeft-tooltip.offsetWidth/2))+'px';tooltip.style.top=Math.max(4,point.y-42)+'px';};
      group.addEventListener('focus',inspect);group.addEventListener('mouseenter',inspect);
      group.addEventListener('mouseleave',()=>tooltip.hidden=true);group.addEventListener('blur',()=>tooltip.hidden=true);
      chart.append(group);
      const every=unit==='รายการ'?1:Math.max(1,Math.ceil(rows.length/6));
      if(index===0||index===rows.length-1||index%every===0){
        const short=new Date(r.date+'T00:00:00Z').toLocaleDateString('th-TH',{timeZone:'UTC',day:'numeric',month:'short'});
        chart.append(svg('text',{x:point.x,y:height-12,'text-anchor':index===0?'start':index===rows.length-1?'end':'middle',class:'plot-date-label'},short));
      }
    });
    const tooltip=document.createElement('div');tooltip.className='plot-tooltip';tooltip.role='status';tooltip.hidden=true;
    const scroll=document.createElement('div');scroll.className='plot-scroll';scroll.append(chart);holder.append(scroll,axis,tooltip);
    const selected=l.points.find(p=>p.date===selectedDate);scroll.scrollLeft=selected?Math.max(0,selected.x-holder.clientWidth*.65):Math.max(0,width-holder.clientWidth);
  }
  function select(holder,date){for(const point of holder.querySelectorAll('.drop-point')){const active=point.dataset.date===date;point.classList.toggle('selected',active);point.setAttribute('aria-pressed',String(active));const circle=point.querySelector('circle');if(circle)circle.setAttribute('r',active?'4.5':'3.3');}}
  const api={layout,render,select,availableRows,fireRows};if(typeof module==='object'&&module.exports)module.exports=api;else root.DropLineChart=api;
})(typeof globalThis==='undefined'?this:globalThis);
