// Only the launcher is on the application startup path.
export function installDesignLauncher(target){
  const button=target.document?.getElementById?.('mProjectDesign');
  let current,disposed=false,pending;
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
    current?.dispose();
  }};
}
