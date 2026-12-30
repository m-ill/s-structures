// Small synthetic studies. No dependence on a previous project or saved
// result. Every selection goes through the same editor, worker and report.
import {createModel} from '../../core/model.js';
import {DESIGN_VERSION} from '../../design/engine/input.js';
import {stagePracticalDesignInput} from '../../modeling/practicalDesignInputs.js';

function column(model){
  model.nodes=[{id:'A',x:0,y:0,z:0,support:'fixed'},{id:'B',x:0,y:0,z:3}];
  model.members=[{id:'C1',n1:'A',n2:'B',type:'frame',matId:'concrete',secId:'rcsq400'}];
  model.loads=[{id:'P',node:'B',type:'nodal',dir:'-z',case:'D',P:200},
    {id:'Q',node:'B',type:'nodal',dir:'+x',case:'D',P:9}];
  model.analysisSettings.includeSelfWeight=true;
  return {name:'연습 · 기둥 단면과 주근 수',analysis:{selfWeight:'native'},
    settings:{mode:'both',goal:'steel',columnSearch:'perimeter',maxTrials:32,maxIterations:1},
    catalog:{column:{b:[300,400],h:[300,400],diameter:[19,22],top:[2,3],side:[0,1],
      tie:[10],cover:[45],spacing:[150]}}};
}

function deep(model){
  const ref='Deep-400x800';
  stagePracticalDesignInput(model,{type:'section-record',id:ref,name:'RC 400×800',version:1,
    shape:'RECT',B:400,H:800,dimensionUnit:'mm',sourceNote:'검토 연습용 직사각형 단면'},[]);
  model.nodes=[{id:'A',x:0,y:0,z:0,support:'pin'},{id:'B',x:2.5,y:0,z:0,
    support:'custom',fix:[false,true,true,false,false,false]}];
  model.members=[{id:'G1',n1:'A',n2:'B',type:'frame',matId:'concrete',secId:ref+'@1',
    localAxis:{strongAxis:'z',roll:0}}];
  model.loads=[{id:'W',member:'G1',dir:'-z',case:'D',type:'udl',w:50}];
  const deepBeam={axis:'y',load:'uniform',supportMm:200,developmentMm:1300,web:'distributed',anchor:'unconfined'};
  return {name:'연습 · 등분포 깊은 보',analysis:{selfWeight:'delta'},
    settings:{mode:'evaluate',crackEnvironment:'dry'},members:[{id:'G1',deepBeam}],
    seed:{diameter:19,spacing:90,tie:13,top:4,bottom:4,side:5}};
}

function torsion(model){
  const members=[];
  const kinds=[['BOX','box150',{fabrication:'saw'}],['PIPE','pipe165',{fabrication:'erw'}],
    ['H','h300',{warping:'fixed-free'}]];
  for(const [y,[id,secId,rule]] of kinds.entries()){
    const n1=id+'-i',n2=id+'-j';
    model.nodes.push({id:n1,x:0,y,z:0,support:'fixed'},{id:n2,x:2,y,z:0});
    model.members.push({id,n1,n2,type:'frame',matId:'steel',secId});
    model.loads.push({id:id+'-T',type:'mmoment',member:id,axis:'x',M:.45,at:1,case:'L'});
    members.push({id,...rule});
  }
  return {name:'연습 · 강관과 H형강 비틀림',members,analysis:{selfWeight:'add'},
    settings:{mode:'evaluate',deflectionLimit:250}};
}

export function designExample(type){
  const model=createModel();
  Object.assign(model.analysisSettings,{includeSelfWeight:false,shearDeformation:false});
  model.loadCombinations=[
    {id:'U',name:'강도',type:'strength',factors:type==='column'?{D:1.4}:type==='deep'?{D:1.2}:{D:1.2,L:1.5}},
    {id:'S',name:'사용',type:'service',factors:type==='torsion'?{D:1,L:1}:{D:1}}];
  if(!['column','deep','torsion'].includes(type))throw Error('DESIGN_EXAMPLE_UNKNOWN');
  const input={column,deep,torsion}[type](model);
  model.projectName=input.name;
  return {version:DESIGN_VERSION,model,...input};
}
