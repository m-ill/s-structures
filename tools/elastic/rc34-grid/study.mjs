// Explicit trial marker required. Never write these options to the project book.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {registerHooks} from 'node:module';

export const C675='9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3';
export const dimensions675={
 d00:[4244,3177,580],dnn:[4242,3175,580],dnp:[4242,3179,580],dpn:[4246,3175,580],dpp:[4246,3179,580]
};
export const product=p=>pathToFileURL(resolve('src',p+'.js')).href;
export const layoutModule=product('design/foundation/footingBarLayout');
export function connectTrial(){
 // Only this process, and only the explicit experiment in center.mjs.
 // No source text replacement. Untagged calls delegate to the original module.
 return registerHooks({resolve(spec,ctx,next){
  const v=next(spec,ctx);
  return v.url===layoutModule?{url:new URL('./center.mjs',import.meta.url).href,shortCircuit:true}:v;
 }});
}
export function proposal675(g,name){
 const [x,y,h]=dimensions675[name];
 const f=structuredClone(g);
 assert(f.columnDepth===.675&&f.columnWidth===.675&&f.columnEmbedmentLength===.4);
 assert(f.reinforcement.topL.designation==='D16'&&f.reinforcement.topB.designation==='D16');
 assert(f.reinforcement.bottomL.designation==='D13'&&f.reinforcement.bottomB.designation==='D13');
 f.B=x/1000;f.L=y/1000;f.thickness=h/1000;f.cover=.089;
 f.barDistribution='kds-centered-band';
 f.experimentalTopBCentre=true;
 f.experimentalTopLCenterPitchMm=136;
 f.reinforcement.topB.spacing=.136;
 f.reinforcement.topL.spacing=.225; // outside strip maximum, independent central pitch
 f.reinforcement.bottomB.spacing=.095;
 f.reinforcement.bottomL.spacing=.115;
 return f;
}

export function complete(check,context){
 assert(check?.status==='OK'&&!check.incomplete&&!(check.incompleteReasons?.length)&&
        Number.isFinite(check.ratio)&&check.ratio>=0&&check.ratio<=1+1e-9,
        [context,check?.status,check?.incomplete?'incomplete':'',check?.reason].join(' '));
 return check.ratio;
}
