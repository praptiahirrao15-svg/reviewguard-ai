export async function deliverAlertWithoutBlocking(invoke:()=>Promise<unknown>){try{await invoke();return true}catch{return false}}
