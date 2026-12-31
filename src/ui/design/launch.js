// Only the launcher is on the application startup path.
export function installDesignLauncher(target){
  const button=target.document?.getElementById?.('mProjectDesign');
  const workflow=target.document?.getElementById?.('mProjectWorkflow');
  let current,disposed=false,pending,workspace;
  const project={
    async open(input,seed){
      try{
        const {projectWorkspace}=await import('../project/workspace.js');
        if(disposed)return;
        workspace??=projectWorkspace(target);
        workspace.open(input,seed);
      }catch(e){target.alert?.('프로젝트 설계 창을 열지 못했습니다. '+e.message);}
    },
    openCurrent(seed){return project.open(undefined,seed);},
    inspect(args){return workspace?.inspect(args)??{ok:false,code:'PROJECT_REVIEW_REQUIRED'};}
  };
  target.SStructuresProjectDesign=project;
  const launch=()=>project.open();
  workflow?.addEventListener?.('click',launch);
  async function open(){
    try{
      pending??=import('./workspace.js');
      const {designWorkspace}=await pending;
      if(disposed)return;
      current??=designWorkspace(target);
      current.open();
    }catch(e){
      pending=null;
      target.alert?.('단면·배근 도구를 열지 못했습니다. '+e.message);
    }
  }
  button?.addEventListener?.('click',open);
  return {open,dispose(){
    disposed=true;
    button?.removeEventListener?.('click',open);
    workflow?.removeEventListener?.('click',launch);
    if(target.SStructuresProjectDesign===project)delete target.SStructuresProjectDesign;
    workspace?.dispose();
    current?.dispose();
  }};
}
