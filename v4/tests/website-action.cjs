// Build a disposable website-action edition using the upstream builder and runtime.
// Remote plans cross into a publisher iframe here. Keep the production desk on
// local coded tools until its consent and evidence model support that boundary.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const upstream = path.resolve(process.argv[2]);
const runtime = path.join(upstream,'runtime');
const builder = path.join(upstream,'scripts/build_network.mjs');
const root = path.join(__dirname,'../public');
const desk = 'https://desk.test';
const cases = [['air','district','reading_id'],['clinic','district','patient_id'],['library','branch','member_id']];
const json = file => JSON.parse(fs.readFileSync(file,'utf8'));
const write = (file,obj) => fs.writeFileSync(file,JSON.stringify(obj,null,2)+'\n');

function prepare(temp, site) {
  const dir = path.join(temp,site);
  fs.cpSync(path.join(root,site),dir,{recursive:true});
  const file = path.join(dir,'agent-manifest.json');
  const manifest = json(file);
  const source = path.join(dir,manifest.networks[0].name+'.hocon');
  const network = json(source);
  if(site==='main') {
    const agent=network.tools[0];
    const labels={};
    agent.tools=agent.tools.map(ref=>{
      const name=new URL(ref).pathname.slice(1);
      const url='https://'+name.split('_')[0]+'.test/'+name;
      labels[url]=network.link_labels[ref];
      return url;
    });
    network.link_labels=labels;
    manifest.allowed_peers=agent.tools.map(url=>new URL(url).origin);
    write(source,network);
    write(file,manifest);
  } else {
    const [agent,tool] = network.tools;
    assert.equal(tool.class,'DataSteward');
    const action = 'website_data_steward';
    agent.instructions = agent.instructions.replaceAll('data_steward',action);
    agent.tools = [action];
    network.tools[1] = {name:action,toolbox:action,function:tool.function};
    manifest.actions = {version:1,module:'./read.js',bridge:'./bridge/action-bridge.html',agentTools:['data_steward']};
    write(source,network);
    write(file,manifest);
    fs.mkdirSync(path.join(dir,'bridge'));
    fs.writeFileSync(path.join(dir,'bridge/bridge-actions.js'),"export {registerActions} from '../read.js';\n");
    const code = `import {ToolSandbox} from './runtime/sandbox.js';
export function registerActions(actions) {
  const remote = location.pathname.includes('/bridge/');
  actions.register({
    name:'data_steward',description:'Run an aggregate query under the published terms.',
    effect:'read', availability:remote?'bridge':'local-only',
    callerOrigins:[${JSON.stringify(desk)}],inputSchema:${JSON.stringify(tool.function.parameters)},
    async execute(args){
      const box=new ToolSandbox({workerUrl:new URL('./runtime/sandbox-worker.js',import.meta.url).href});
      try {
        return (await box.invoke({bundleUrl:new URL('./coded_tools.js',import.meta.url).href,
          integrity:${JSON.stringify(manifest.coded_tools.integrity)},className:'DataSteward',args})).result;
      } finally {box.dispose()}
    }
  });
}`;
    fs.writeFileSync(path.join(dir,'read.js'),code);
  }
  const args = [builder,source,'--manifest',file,'--runtime',runtime];
  for (const flags of [[],['--check']]) {
    try {execFileSync(process.execPath,[...args,...flags],{stdio:'pipe'});}
    catch(e) {throw Error(String(e.stdout)+' '+String(e.stderr));}
  }
  console.log(site,'builder OK');
}

async function run(temp) {
  for(const site of ['main',...cases.map(c=>c[0])]) prepare(temp,site);
  const deskConfig=json(path.join(temp,'main/data_desk.network.json'));
  for(const site of ['air','clinic']) assert(deskConfig.tools[0].tools.includes('https://'+site+'.test/'+site+'_steward'));
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const page=await browser.newPage();
    page.on('pageerror',e=>console.error(e.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(!/^https:\/\/(desk|clinic|library|air)\.test$/.test(url.origin))return route.abort();
      if(url.origin===desk && url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Action test</title>'});
      const isRuntime=url.pathname.startsWith('/runtime/');
      const base=isRuntime?runtime:path.join(temp,url.hostname.split('.')[0]);
      const file=path.resolve(base,url.pathname.slice(isRuntime?9:1));
      if(!file.startsWith(base+path.sep)||!fs.existsSync(file))return route.abort();
      const headers={'Access-Control-Allow-Origin':'*'};
      if(file.endsWith('sandbox-worker.js'))headers['Content-Security-Policy']="default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
      return route.fulfill({path:file,headers});
    });
    await page.goto(desk);
    for(const [site,group,id] of cases){
      const exercise=tampered=>page.evaluate(async ({site,group,id,tampered})=>{
        const {ActionRegistry}=await import('/runtime/actions.js');
        const {registerRemoteActions}=await import('/runtime/action-transport.js');
        const scope={base:'https://'+site+'.test',network:site+'_steward'};
        const manifest=await (await fetch(scope.base+'/agent-manifest.json')).json();
        const registry=new ActionRegistry();
        await registerRemoteActions(registry,scope,manifest);
        const entries=registry.catalog(scope);
        if(entries.length!==1 || entries[0].effect!=='read' || entries[0].name!=='data_steward')throw Error(JSON.stringify(registry.discoveryIssues));
        const invoke=async key=>{
          const args={plan:{groupBy:[key],measures:[{fn:'count'}],filters:[]}};
          const plan=registry.prepare({kind:'action',action:entries[0].ref,arguments:args});
          if(plan.length!==1 || plan[0].entry.effect!=='read')throw Error('Unexpected action');
          const [receipt]=await registry.execute(plan,async()=>true,crypto.randomUUID());
          if(tampered) return receipt.status!=='succeeded' && /integrity check failed/.test(receipt.error);
          if(receipt.status!=='succeeded')throw Error(receipt.error || receipt.status);
          return receipt.result;
        };
        if(tampered) return invoke(group);
        const allowed=await invoke(group),denied=await invoke(id);
        return [allowed.groups?.length,denied.refused && !denied.groups];
      },{site,group,id,tampered});
      const result=await exercise(false);
      assert.deepEqual(result,[site==='library'?4:7,true]);
      console.log(site,'groups, identifier refused',result);
      // Each read starts a new bridge frame. A different bundle must fail before execution.
      await page.route('https://'+site+'.test/coded_tools.js',route=>route.fulfill({
        contentType:'text/javascript',body:'export class DataSteward { invoke() { return {} } }'
      }));
      const rejected=await exercise(true);
      assert.equal(rejected,true,site+' did not reject the altered bundle');
      console.log(site,'altered bundle rejected');
    }
  } finally {await browser.close()}
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'covenant-action-'));
run(temp).finally(()=>fs.rmSync(temp,{recursive:true,force:true}));
