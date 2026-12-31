import {esc} from './reportKit.js';

export const ink='#182d3c',gray='#485f6b',light='#a7b9c2',accent='#006d70',change='#aa3719';
export function px(n) {
  if(!Number.isFinite(n))throw Error('PLAN_COORDINATES_INVALID');
  return Number(n.toFixed(3));
}
export const at=(x,y)=>px(x)+' '+px(y);
export const line=(x,y,u,v,c=ink,w=1,dash='')=>
  '<path d="M'+at(x,y)+'L'+at(u,v)+'" fill="none" stroke="'+c+'" stroke-width="'+px(w)+'"'+
  (dash?' stroke-dasharray="'+dash+'"':'')+'/>';
export const circle=(x,y,r,fill,stroke='none',width=1)=>
  '<circle cx="'+px(x)+'" cy="'+px(y)+'" r="'+px(r)+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+px(width)+'"/>';
export const rect=(x,y,w,h,fill,stroke='none',width=1)=>
  '<rect x="'+px(x)+'" y="'+px(y)+'" width="'+px(w)+'" height="'+px(h)+
  '" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+px(width)+'"/>';
export const words=(x,y,value,size=11,color=ink,weight=400,anchor='middle',angle=0)=>
  '<text transform="translate('+at(x,y)+')'+(angle?' rotate('+px(angle)+')':'')+
  '" y="'+px(.34*size)+'" text-anchor="'+anchor+'" font-size="'+size+'" fill="'+color+
  '" font-weight="'+weight+'">'+esc(value)+'</text>';
export const shapeGroup=(kind,item,body)=>'<g data-plan-'+kind+'="'+esc(item.id)+'"'+
  (item.changed?' data-plan-changed="true"':'')+'><title>'+esc(item.id)+'</title>'+body+'</g>';
export const svg=(w,h,title,body)=>
  '<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 '+w+' '+h+
  '" role="img" aria-label="'+esc(title)+'" style="display:block;background:#fff;font-family:'+
  '&quot;Nanum Gothic&quot;,&quot;Malgun Gothic&quot;,sans-serif"><title>'+esc(title)+'</title>'+body+'</svg>';

function unit(c) {
  return /\d/.test(c) ? .65 : /[A-HJ-VXYZ]/.test(c) ? .82 : /[ilI.,\s]/.test(c) ? .37 : /[-a-z]/.test(c) ? .68 : 1.05;
}
export const width=s=>[...String(s)].reduce((a,c)=>a+unit(c),0);
export function shortened(t,max) {
  const s=String(t??'');
  if(width(s)<=max)return s;
  let out='',cost=1;
  for(const c of s) {
    cost+=unit(c);
    if(cost>max)break;
    out+=c;
  }
  return out+'…';
}

// Cross-section on local +z (right) and +y (up) axes, centred at the origin.
export function profile(s,k,fill,stroke,weight=1) {
  const b=s.b*k,h=s.h*k,tw=s.web*k,tf=s.flange*k;
  if(['PIPE','CIRCLE'].includes(s.name)) {
    return circle(0,0,b/2,fill,stroke,weight)+
      (s.name==='PIPE'&&tw>0&&tw<b/2?circle(0,0,b/2-tw,'white',stroke,weight):'');
  }
  if(s.name==='H'&&tw>0&&tw<b&&tf>0&&2*tf<h) {
    const a=b/2,c=h/2,d=tw/2,f=c-tf;
    const p=[[-a,-c],[a,-c],[a,-f],[d,-f],[d,f],[a,f],[a,c],[-a,c],[-a,f],[-d,f],[-d,-f],[-a,-f]];
    return '<path d="M'+p.map(([x,y])=>at(x,y)).join('L')+'Z" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+weight+'"/>';
  }
  const out=rect(-b/2,-h/2,b,h,fill,stroke,weight);
  if(s.name==='BOX'&&tw>0&&tw<b/2&&tf>0&&tf<h/2)return out+rect(-b/2+tw,-h/2+tf,b-2*tw,h-2*tf,'white',stroke,weight);
  return out;
}
