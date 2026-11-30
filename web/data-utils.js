/* Pure selection and concentration calculations shared with the tests. */
(function(root){
  const labels={pm25:'PM₂.₅',pm1:'PM₁',pm01:'PM₀.₁',aod550:'AOD 550 nm'};
  const breaks={pm25:[15,25,37.5,75],pm1:[12,20,30,60],pm01:[2.25,3.75,5.63,11.25],aod550:[.1,.16,.23,.29,.36,.42,.49,.55,.61,.68,.74,.81,.87,.94]};
  const palette=['#95dcff','#beea8f','#ffe593','#ffc295','#da8b85'];
  const aodPalette=['#d2d5ef','#b6bbdf','#9ea5ce','#b9bd8b','#cdcf57','#e3df27','#f4e915','#fff000','#ffd100','#ffb000','#ff8a00','#ff6500','#ff3900','#ff1600','#f40000'];
  function color(value,pollutant='pm25'){
    if(!Number.isFinite(value)||value<0)return null;
    const index=breaks[pollutant].findIndex(limit=>value<=limit);
    const colors=pollutant==='aod550'?aodPalette:palette;return colors[index<0?colors.length-1:index];
  }
  function concentration(pm25,pollutant='pm25'){
    if(!Number.isFinite(pm25)||pm25<0)return null;
    const value=pollutant==='pm1'?.8*pm25-.71:pollutant==='pm01'?.14*pm25-.4:pm25;
    // Do not silently replace negative empirical predictions with zero.
    return value>=0?value:null;
  }
  function thaiDay(value=new Date()){
    return new Date(new Date(value).getTime()+7*3600000).toISOString().slice(0,10);
  }
  function nearest(hours,now=new Date()){
    const time=+new Date(now);
    return hours.filter(h=>h.status==='Available').reduce((best,h)=>{
      const delta=Math.abs(+new Date(h.valid_time)-time);
      return !best||delta<Math.abs(+new Date(best.valid_time)-time)||
        (delta===Math.abs(+new Date(best.valid_time)-time)&&h.valid_time<best.valid_time)?h:best;
    },null);
  }
  function sourceForDay(preference,maiacDay){
    return preference==='auto'?(maiacDay?.available_cells>0?'maiac':'cams'):preference;
  }
  function areaMean(cells,weights,pollutant='pm25'){
    let total=0,sum=0;
    for(const c of cells){
      const value=concentration(c[2],pollutant),weight=weights.get(c[0]);
      if(value===null||!Number.isFinite(weight)||weight<=0)continue;
      total+=weight;sum+=value*weight;
    }
    return total?sum/total:null;
  }
  const api={labels,breaks,palette,aodPalette,color,concentration,thaiDay,nearest,sourceForDay,areaMean};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.KKData=api;
})(typeof globalThis==='undefined'?this:globalThis);
